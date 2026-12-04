import { describe, expect, it } from "vitest";
import { canTransition, IllegalTransitionError, transition } from "@/lib/dispatch/stateMachine";
import { generateTremorTaps } from "@/lib/morse/tremorSim";

describe("cockpit state machine", () => {
  it("allows the required happy path", () => {
    let state = transition("IDLE", "CALIBRATING");
    state = transition(state, "TAPPING");
    state = transition(state, "RESOLVING");
    state = transition(state, "SAFETY_GATE");
    state = transition(state, "DISPATCHED");
    expect(state).toBe("DISPATCHED");
  });

  it("gives Safety Gate exactly confirm and abort exits", () => {
    expect(canTransition("SAFETY_GATE", "DISPATCHED")).toBe(true);
    expect(canTransition("SAFETY_GATE", "ABORTED")).toBe(true);
    for (const forbidden of ["IDLE", "CALIBRATING", "TAPPING", "RESOLVING", "SAFETY_GATE"] as const) {
      expect(() => transition("SAFETY_GATE", forbidden)).toThrow(IllegalTransitionError);
    }
  });
});

describe("tremor simulator", () => {
  it("is deterministic and includes sub-35ms noise without changing intended Morse", () => {
    const a = generateTremorTaps("SR", { seed: 42, bounceProbability: 0.8 });
    const b = generateTremorTaps("SR", { seed: 42, bounceProbability: 0.8 });
    expect(a).toEqual(b);
    expect(a.morse).toBe("... .-.");
    expect(a.presses.some((p) => p.kind === "bounce" && p.upAt - p.downAt < 35)).toBe(true);
    expect(a.presses.filter((p) => p.kind === "calibration")).toHaveLength(3);
    expect(a.presses.filter((p) => p.kind === "symbol")).toHaveLength(6);
  });
});
