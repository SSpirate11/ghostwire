import "server-only";
import { citeById, uniqueCitations } from "./citations";
import { buildEfficiency } from "./efficiency";
import { checkGrounding, LLM_OUTPUT_JSON_SCHEMA, llmOutputSchema, type LlmOutput } from "./grounding";
import { buildIntent, resolveLocally, selectTarget, type IntentMeta, type ResolutionTarget } from "./localResolver";
import { format12h } from "./time";
import type { ResolveRequest, ResolveResponse, ResolvedIntent } from "./types";

export type LlmProvider = "openai" | "anthropic";

const TIMEOUT_MS = 12_000;

interface LlmEnv {
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
}

export function configuredProvider(env: LlmEnv): LlmProvider | null {
  if (env.OPENAI_API_KEY) return "openai";
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
}

const SYSTEM_PROMPT = `You are the drafting engine of GhostWire, an accessibility cockpit for a person with severe motor disability who communicates with a single switch in Morse code.
Rules:
- Use ONLY facts found in CONTEXT or BASELINE. Never invent names, phone numbers, medications, doses, times, dates, addresses, temperatures or URLs.
- Keep the person's voice: warm, brief, first person, signed with their preferred name. Urgent alerts may be written in the third person.
- The message must stay under 90 words and keep every concrete fact from BASELINE that the recipient needs.
- citedMemoryIds must list the CONTEXT record ids the message relies on.
- For SHORTHAND input, keep actionType equal to BASELINE.actionType.
- For FULL morse text, choose the actionType and recipientContactId that best match the text, using only contacts in CONTEXT.
- You only draft. You never send anything; the person must confirm in a safety gate first.`;

function buildUserPrompt(req: ResolveRequest, baseline: ResolvedIntent | null): string {
  return JSON.stringify({
    INPUT: req.input,
    LOCAL_TIME: { date: req.clock.date, time: format12h(req.clock.time) },
    BASELINE: baseline && {
      actionType: baseline.actionType,
      recipient: baseline.recipient,
      title: baseline.title,
      message: baseline.message,
      citedMemoryIds: baseline.citations.map((c) => c.id),
    },
    CONTEXT: req.context,
  });
}

async function callOpenAi(env: LlmEnv, user: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.3,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "ghostwire_intent", strict: true, schema: LLM_OUTPUT_JSON_SCHEMA },
      },
    }),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string | null; refusal?: string | null } }[] };
  const msg = body.choices?.[0]?.message;
  if (msg?.refusal) throw new Error("OpenAI refused");
  if (!msg?.content) throw new Error("OpenAI returned no content");
  return JSON.parse(msg.content);
}

async function callAnthropic(env: LlmEnv, user: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL || "claude-haiku-4-5",
      max_tokens: 800,
      temperature: 0.3,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: user }],
      tools: [{ name: "submit_intent", description: "Submit the drafted intent.", input_schema: LLM_OUTPUT_JSON_SCHEMA }],
      tool_choice: { type: "tool", name: "submit_intent" },
    }),
  });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
  const body = (await res.json()) as { content?: { type: string; input?: unknown }[] };
  const block = body.content?.find((b) => b.type === "tool_use");
  if (!block?.input) throw new Error("Anthropic returned no tool input");
  return block.input;
}

function withNote(res: ResolveResponse, note: string): ResolveResponse {
  if (!res.ok) return res;
  const prior = res.intent.resolverNote;
  return { ok: true, intent: { ...res.intent, resolverNote: prior ? `${note} ${prior}` : note } };
}

function groundedFacts(req: ResolveRequest): string[] {
  const times = [
    req.clock.time,
    ...req.context.events.map((e) => e.start),
    ...req.context.medications.flatMap((m) => m.schedule),
  ];
  return times.map(format12h);
}

function applyDraft(intent: ResolvedIntent, out: LlmOutput, citedIds: string[], req: ResolveRequest, provider: LlmProvider): ResolvedIntent {
  const replace = (s: string) => s.split(intent.message).join(out.message);
  const plan = {
    ...intent.plan,
    ntfy: { ...intent.plan.ntfy, message: replace(intent.plan.ntfy.message) },
    ics: intent.plan.ics && { ...intent.plan.ics, description: replace(intent.plan.ics.description) },
    webhook: intent.plan.webhook && {
      ...intent.plan.webhook,
      payload: { ...intent.plan.webhook.payload, message: out.message },
    },
  };
  return {
    ...intent,
    title: out.title,
    message: out.message,
    plan,
    citations: uniqueCitations([...intent.citations, ...citedIds.map((id) => citeById(req.context, id, req.clock.date))]),
    efficiency: buildEfficiency(intent.input.taps, intent.actionType, out.message, intent.efficiency.outputs),
    resolver: provider,
  };
}

/**
 * Resolve with an LLM when a key is configured. The deterministic local resolver always
 * runs first and supplies the grounded baseline, the dispatch plan and the endpoints;
 * the LLM can only redraft text (and, for Full Morse, pick the action and recipient),
 * and any draft that fails the grounding check is discarded.
 */
export async function resolveWithLlm(req: ResolveRequest, meta: IntentMeta, env: LlmEnv): Promise<ResolveResponse> {
  const baseline = resolveLocally(req, meta);
  const provider = configuredProvider(env);
  if (!provider) return baseline;
  // Unknown shorthand stays unknown: the model must not guess what a code means.
  if (!baseline.ok && req.input.mode === "shorthand") return baseline;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const user = buildUserPrompt(req, baseline.ok ? baseline.intent : null);
    const raw = provider === "openai" ? await callOpenAi(env, user, ctrl.signal) : await callAnthropic(env, user, ctrl.signal);
    const parsed = llmOutputSchema.safeParse(raw);
    if (!parsed.success) return withNote(baseline, `${provider} output failed schema validation; used local resolver.`);
    const out = parsed.data;

    let grounded: ResolveResponse = baseline;
    if (req.input.mode === "full") {
      const base = selectTarget(req);
      const target: ResolutionTarget = {
        action: out.actionType,
        shortcut: req.context.shortcuts.find((s) => s.action === out.actionType) ?? null,
        contactId: out.recipientContactId ?? base?.contactId ?? null,
      };
      grounded = buildIntent(req, target, meta);
    }
    if (!grounded.ok) return withNote(baseline, `${provider} picked an action that cannot be grounded; used local resolver.`);

    const trustedText = `${JSON.stringify(req.context)} ${grounded.intent.title} ${grounded.intent.message}`.toLowerCase();
    const draftText = `${out.title} ${out.message}`;
    const possibleNames = new Set<string>();
    const namePatterns = [
      /\b(?:Hi|Hello|Dear|To|From)\s*:?\s*([A-Z][A-Za-z'-]*(?:\s+[A-Z][A-Za-z'-]*)?)/g,
      /\b(?:Dr|Mr|Mrs|Ms)\.?\s+([A-Z][A-Za-z'-]+)/g,
      /\b([A-Z][a-z'-]+\s+[A-Z][a-z'-]+)\b/g,
    ];
    for (const pattern of namePatterns) {
      for (const match of draftText.matchAll(pattern)) {
        const candidate = match[1]?.replace(/^(?:Hi|Hello|Dear|To|From)\s+/i, "").trim();
        if (candidate) possibleNames.add(candidate);
      }
    }
    const unknownName = [...possibleNames].find((name) => !trustedText.includes(name.toLowerCase()));
    if (unknownName) {
      return withNote(baseline, `${provider} draft rejected (name "${unknownName}" is not grounded); used local resolver.`);
    }

    const check = checkGrounding(out, req.context, grounded.intent, groundedFacts(req));
    if (!check.ok) return withNote(baseline, `${provider} draft rejected (${check.reason}); used local resolver.`);
    return { ok: true, intent: applyDraft(grounded.intent, out, check.citedIds, req, provider) };
  } catch (err) {
    const reason = err instanceof Error ? (err.name === "AbortError" ? "timed out" : err.message) : "error";
    return withNote(baseline, `${provider} unavailable (${reason}); used local resolver.`);
  } finally {
    clearTimeout(timer);
  }
}
