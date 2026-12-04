import "server-only";
import { lookup as dnsLookup } from "node:dns/promises";
import { z } from "zod";
import { resolvedIntentSchema } from "../agent/types";
import { NTFY_DEFAULT_BASE, sendNtfy } from "./ntfy";
import { assertConfirmed, SafetyGateError } from "./safetyGate";
import type { ChannelResult, DispatchResponse } from "./types";
import { assertPublicHttpsUrl, UnsafeUrlError, type Lookup } from "./urlGuard";

export const dispatchRequestSchema = z.object({
  intent: resolvedIntentSchema,
  // Optional at schema level so absence reaches assertConfirmed and yields a Safety Gate 403.
  confirmation: z.unknown().optional(),
});

export interface ServerDispatchEnv {
  GHOSTWIRE_DISPATCH_DRY_RUN?: string;
  NTFY_BASE_URL?: string;
}

export interface ServerDispatchDeps {
  fetchImpl?: typeof fetch;
  lookup?: Lookup;
}

const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

async function validateWebhookDryRun(url: string, deps: ServerDispatchDeps): Promise<ChannelResult> {
  try {
    const safe = await assertPublicHttpsUrl(url, deps.lookup ?? defaultLookup);
    return { channel: "webhook", status: "dry-run", detail: `Would POST ${safe.host}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { channel: "webhook", status: "failed", detail: `Refused: ${message}` };
  }
}

async function postWebhook(url: string, payload: unknown, deps: ServerDispatchDeps): Promise<ChannelResult> {
  try {
    const safe = await assertPublicHttpsUrl(url, deps.lookup ?? defaultLookup);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const res = await (deps.fetchImpl ?? fetch)(safe, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "GhostWire/0.1" },
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: ctrl.signal,
      });
      return res.ok
        ? { channel: "webhook", status: "sent", detail: `POST ${safe.host} → HTTP ${res.status}` }
        : { channel: "webhook", status: "failed", detail: `POST ${safe.host} → HTTP ${res.status}` };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const msg = err instanceof UnsafeUrlError ? `Refused: ${err.message}` : (err as Error).name === "AbortError" ? "Timed out" : (err as Error).message;
    return { channel: "webhook", status: "failed", detail: msg };
  }
}

/**
 * Validate and send a confirmed intent. Returns an HTTP status and body for the route.
 * Never sends anything unless the Safety Gate confirmation is valid for this intent.
 */
export async function performDispatch(
  body: unknown,
  env: ServerDispatchEnv,
  deps: ServerDispatchDeps = {},
): Promise<{ status: number; body: DispatchResponse }> {
  const parsed = dispatchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return { status: 400, body: { ok: false, results: [], error: "Invalid dispatch request" } };
  }
  const { intent, confirmation } = parsed.data;
  try {
    assertConfirmed(intent, confirmation);
  } catch (err) {
    if (err instanceof SafetyGateError) {
      return { status: 403, body: { ok: false, results: [], error: `${err.code}: ${err.message}` } };
    }
    throw err;
  }

  const dryRun = env.GHOSTWIRE_DISPATCH_DRY_RUN === "1";
  const { ntfy, webhook } = intent.plan;

  const ntfyTask: Promise<ChannelResult> = dryRun
    ? Promise.resolve({ channel: "ntfy", status: "dry-run", detail: `Would POST ntfy.sh/${ntfy.topic} (priority ${ntfy.priority})` })
    : sendNtfy(ntfy, { base: env.NTFY_BASE_URL || NTFY_DEFAULT_BASE, fetchImpl: deps.fetchImpl }).then((r) =>
        r.ok
          ? { channel: "ntfy", status: "sent", detail: `Pushed to ntfy.sh/${ntfy.topic}${r.id ? ` (id ${r.id})` : ""}` }
          : { channel: "ntfy", status: "failed", detail: `ntfy.sh/${ntfy.topic}: ${r.error ?? "failed"}` },
      );

  const webhookTask: Promise<ChannelResult> = !webhook
    ? Promise.resolve({ channel: "webhook", status: "skipped", detail: "No webhook URL in Context Memory" })
    : dryRun
      ? validateWebhookDryRun(webhook.url, deps)
      : postWebhook(webhook.url, webhook.payload, deps);

  const settled = await Promise.allSettled([ntfyTask, webhookTask]);
  const results: ChannelResult[] = settled.map((s, i) =>
    s.status === "fulfilled"
      ? s.value
      : { channel: i === 0 ? "ntfy" : "webhook", status: "failed", detail: String(s.reason) },
  );
  const ok = results.every((r) => r.status !== "failed");
  return { status: 200, body: { ok, results } };
}
