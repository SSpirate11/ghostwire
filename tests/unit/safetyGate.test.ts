import { describe, expect, it, vi } from "vitest";
import { dispatchConfirmed } from "@/lib/dispatch/client";
import {
  assertConfirmed,
  decideGatePress,
  GATE_ARM_DELAY_MS,
  openGate,
  SafetyGateError,
} from "@/lib/dispatch/safetyGate";
import type { ResolvedIntent } from "@/lib/agent/types";

const intent = { id: "intent-test" } as ResolvedIntent;

describe("Mandatory Safety Gate", () => {
  it("ignores a press that began before the gate armed", () => {
    const gate = openGate(intent.id, 1000, "0123456789abcdef");
    expect(gate.armedAt).toBe(1000 + GATE_ARM_DELAY_MS);
    expect(decideGatePress(gate, { start: 1200, end: 1300 }, ".")).toEqual({ decision: "ignore", reason: "before-arm" });
  });

  it("maps dot to confirm and dash or long hold to abort", () => {
    const gate = openGate(intent.id, 1000, "0123456789abcdef");
    const dot = decideGatePress(gate, { start: 1500, end: 1600 }, ".", 42);
    expect(dot).toMatchObject({ decision: "confirm", confirmation: { intentId: intent.id, method: "dot", confirmedAt: 42 } });
    expect(decideGatePress(gate, { start: 1500, end: 1800 }, "-")).toEqual({ decision: "abort", reason: "dash" });
    expect(decideGatePress(gate, { start: 1500, end: 3000 }, "long")).toEqual({ decision: "abort", reason: "long-hold" });
  });

  it("rejects dispatch before fetch when confirmation is missing", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const gate = openGate(intent.id, 1000, "0123456789abcdef");
    await expect(dispatchConfirmed(intent, null, gate, { fetchImpl })).rejects.toBeInstanceOf(SafetyGateError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a dash, another intent, or another gate nonce", () => {
    const gate = openGate(intent.id, 1000, "0123456789abcdef");
    expect(() => assertConfirmed(intent, { intentId: intent.id, nonce: gate.nonce, method: "dash" }, gate)).toThrow(/only a DOT/);
    expect(() =>
      assertConfirmed(intent, { intentId: "intent-other", nonce: gate.nonce, method: "dot", pressStart: 1500, pressEnd: 1600, confirmedAt: 2 }, gate),
    ).toThrow(/different intent/);
    expect(() =>
      assertConfirmed(intent, { intentId: intent.id, nonce: "fedcba9876543210", method: "dot", pressStart: 1500, pressEnd: 1600, confirmedAt: 2 }, gate),
    ).toThrow(/does not match/);
  });
});
