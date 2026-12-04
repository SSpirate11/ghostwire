import { z } from "zod";
import type { PulseClass } from "../morse/calibrator";

/** Presses that begin within this window after the gate opens are ignored. */
export const GATE_ARM_DELAY_MS = 400;

export interface GateTicket {
  intentId: string;
  nonce: string;
  /** Monotonic ms (performance.now()) when the gate opened. */
  openedAt: number;
  /** Presses must start at or after this time to count. */
  armedAt: number;
}

export const confirmationSchema = z.object({
  intentId: z.string().min(1).max(64),
  nonce: z.string().regex(/^[a-f0-9]{16,64}$/),
  method: z.literal("dot"),
  pressStart: z.number(),
  pressEnd: z.number(),
  /** Wall-clock ms when the user confirmed. */
  confirmedAt: z.number(),
});
export type GateConfirmation = z.infer<typeof confirmationSchema>;

export type GateErrorCode =
  | "MISSING_CONFIRMATION"
  | "WRONG_METHOD"
  | "INTENT_MISMATCH"
  | "NONCE_MISMATCH"
  | "PRESS_BEFORE_ARM";

export class SafetyGateError extends Error {
  constructor(
    readonly code: GateErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SafetyGateError";
  }
}

export function randomNonce(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function openGate(intentId: string, now: number, nonce: string = randomNonce()): GateTicket {
  return { intentId, nonce, openedAt: now, armedAt: now + GATE_ARM_DELAY_MS };
}

export type GateDecision =
  | { decision: "confirm"; confirmation: GateConfirmation }
  | { decision: "abort"; reason: "dash" | "long-hold" }
  | { decision: "ignore"; reason: "bounce" | "before-arm" };

/**
 * Decide what one press means at the gate. Only a dot that started after the gate
 * armed confirms. Dashes and long holds abort. Anything else is ignored.
 */
export function decideGatePress(
  ticket: GateTicket,
  press: { start: number; end: number },
  cls: PulseClass,
  wallNow: number = Date.now(),
): GateDecision {
  if (cls === "bounce") return { decision: "ignore", reason: "bounce" };
  if (press.start < ticket.armedAt) return { decision: "ignore", reason: "before-arm" };
  if (cls === "-") return { decision: "abort", reason: "dash" };
  if (cls === "long") return { decision: "abort", reason: "long-hold" };
  return {
    decision: "confirm",
    confirmation: {
      intentId: ticket.intentId,
      nonce: ticket.nonce,
      method: "dot",
      pressStart: press.start,
      pressEnd: press.end,
      confirmedAt: wallNow,
    },
  };
}

/**
 * Throws unless `confirmation` is a dot confirmation for exactly this intent (and,
 * when the gate ticket is known, for this gate opening and pressed after it armed).
 * Every dispatch path calls this before any side effect.
 */
export function assertConfirmed(
  intent: { id: string },
  confirmation: unknown,
  ticket?: GateTicket,
): GateConfirmation {
  const parsed = confirmationSchema.safeParse(confirmation);
  if (!parsed.success) {
    const methodIssue = parsed.error.issues.some((i) => i.path[0] === "method");
    if (methodIssue && confirmation && typeof confirmation === "object") {
      throw new SafetyGateError("WRONG_METHOD", "Safety Gate: only a DOT confirms a dispatch");
    }
    throw new SafetyGateError("MISSING_CONFIRMATION", "Safety Gate: dispatch requires an explicit DOT confirmation");
  }
  const c = parsed.data;
  if (c.intentId !== intent.id) {
    throw new SafetyGateError("INTENT_MISMATCH", "Safety Gate: confirmation is for a different intent");
  }
  if (ticket) {
    if (c.nonce !== ticket.nonce || ticket.intentId !== intent.id) {
      throw new SafetyGateError("NONCE_MISMATCH", "Safety Gate: confirmation does not match the open gate");
    }
    if (c.pressStart < ticket.armedAt) {
      throw new SafetyGateError("PRESS_BEFORE_ARM", "Safety Gate: confirming press started before the gate armed");
    }
  }
  return c;
}
