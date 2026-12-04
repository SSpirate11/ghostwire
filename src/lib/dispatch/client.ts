import type { ResolvedIntent } from "../agent/types";
import { buildIcs, icsFileName } from "./ics";
import { assertConfirmed, type GateConfirmation, type GateTicket } from "./safetyGate";
import type { ChannelResult, DispatchResponse } from "./types";

export interface ClientDispatchDeps {
  fetchImpl?: typeof fetch;
  /** Save a file in the browser. */
  download?: (fileName: string, content: string, mime: string) => void;
  appendMedLog?: (entry: NonNullable<ResolvedIntent["plan"]["medLog"]> & { intentId: string }) => void;
  endpoint?: string;
}

/**
 * Dispatch a confirmed intent. Throws SafetyGateError before any side effect unless
 * the confirmation is a DOT for this exact intent and gate opening.
 */
export async function dispatchConfirmed(
  intent: ResolvedIntent,
  confirmation: GateConfirmation | null | undefined,
  ticket: GateTicket,
  deps: ClientDispatchDeps = {},
): Promise<ChannelResult[]> {
  const confirmed = assertConfirmed(intent, confirmation, ticket);
  const results: ChannelResult[] = [];

  try {
    const res = await (deps.fetchImpl ?? fetch)(deps.endpoint ?? "/api/dispatch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intent, confirmation: confirmed }),
    });
    const body = (await res.json().catch(() => null)) as DispatchResponse | null;
    if (body?.results) results.push(...body.results);
    else results.push({ channel: "ntfy", status: "failed", detail: body?.error ?? `Dispatch API HTTP ${res.status}` });
  } catch (err) {
    results.push({ channel: "ntfy", status: "failed", detail: `Dispatch API unreachable: ${(err as Error).message}` });
  }

  if (intent.plan.ics) {
    if (deps.download) {
      const name = icsFileName(intent.plan.ics);
      deps.download(name, buildIcs(intent.plan.ics), "text/calendar;charset=utf-8");
      results.push({ channel: "ics", status: "sent", detail: `Downloaded ${name}` });
    } else {
      results.push({ channel: "ics", status: "skipped", detail: "No download handler" });
    }
  }

  if (intent.plan.medLog && deps.appendMedLog) {
    deps.appendMedLog({ ...intent.plan.medLog, intentId: intent.id });
    results.push({
      channel: "medlog",
      status: "sent",
      detail: `Logged ${intent.plan.medLog.medicationIds.length} dose(s) at ${intent.plan.medLog.takenAt}`,
    });
  }
  return results;
}

/** Browser download via a temporary object URL. */
export function browserDownload(fileName: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
