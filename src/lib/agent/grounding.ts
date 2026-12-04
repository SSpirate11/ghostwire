import { z } from "zod";
import { ACTION_TYPES, collectMemoryIds, type ContextMemory } from "./context";
import type { ResolvedIntent } from "./types";

/** Strict JSON schema the LLM must fill. All fields required, no extra keys (OpenAI strict mode). */
export const LLM_OUTPUT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["actionType", "recipientContactId", "title", "message", "citedMemoryIds"],
  properties: {
    actionType: { type: "string", enum: [...ACTION_TYPES] },
    recipientContactId: { type: ["string", "null"], description: "A contact id from CONTEXT, or null" },
    title: { type: "string", description: "Short title, max 80 characters" },
    message: { type: "string", description: "The drafted message, max 90 words" },
    citedMemoryIds: {
      type: "array",
      items: { type: "string" },
      description: "IDs of every CONTEXT record the message relies on",
    },
  },
} as const;

export const llmOutputSchema = z.object({
  actionType: z.enum(ACTION_TYPES),
  recipientContactId: z.string().max(64).nullable(),
  title: z.string().min(1).max(120),
  message: z.string().min(1).max(1200),
  citedMemoryIds: z.array(z.string().max(64)).max(20),
});
export type LlmOutput = z.infer<typeof llmOutputSchema>;

export type GroundingResult = { ok: true; citedIds: string[] } | { ok: false; reason: string };

const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
const URL_RE = /\bhttps?:\/\/[^\s"')]+/gi;
const TIME_12H = /\b(1[0-2]|0?[1-9]):[0-5]\d\s?(AM|PM)\b/gi;
const DOSE = /\b\d+(\.\d+)?\s?(mg|mcg|ml|g|units?)\b/gi;
const TEMP = /\b\d{1,2}(\.\d)?\s?°?\s?C\b/g;

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "");
}

/**
 * Reject LLM drafts that mention facts not present in Context Memory or the grounded
 * baseline draft: phone numbers, URLs, clock times, doses and temperatures.
 * Unknown cited IDs are a hard failure too: citations must point at real records.
 */
export function checkGrounding(
  output: LlmOutput,
  ctx: ContextMemory,
  baseline: ResolvedIntent,
  /** Extra grounded strings, e.g. the current time and context times formatted as "3:00 PM". */
  extraFacts: string[],
): GroundingResult {
  const ids = collectMemoryIds(ctx);
  const unknown = output.citedMemoryIds.filter((id) => !ids.has(id));
  if (unknown.length) return { ok: false, reason: `cited unknown memory IDs: ${unknown.join(", ")}` };
  if (output.recipientContactId && !ctx.contacts.some((c) => c.id === output.recipientContactId)) {
    return { ok: false, reason: `recipient "${output.recipientContactId}" is not a contact` };
  }

  const corpus = normalize([JSON.stringify(ctx), baseline.message, baseline.title, ...extraFacts].join(" "));
  const text = `${output.title} ${output.message}`;
  const checks: [string, RegExp][] = [
    ["phone number", PHONE],
    ["URL", URL_RE],
    ["time", TIME_12H],
    ["dose", DOSE],
    ["temperature", TEMP],
  ];
  for (const [label, re] of checks) {
    for (const match of text.match(re) ?? []) {
      if (!corpus.includes(normalize(match))) {
        return { ok: false, reason: `mentioned ${label} "${match.trim()}" that is not in Context Memory` };
      }
    }
  }
  return { ok: true, citedIds: [...new Set(output.citedMemoryIds)] };
}
