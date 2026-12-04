export const COCKPIT_STATES = [
  "IDLE",
  "CALIBRATING",
  "TAPPING",
  "RESOLVING",
  "SAFETY_GATE",
  "DISPATCHED",
  "ABORTED",
] as const;

export type CockpitState = (typeof COCKPIT_STATES)[number];

/**
 * Allowed transitions. SAFETY_GATE has exactly two exits, so nothing (reset, mode
 * change, recalibration, a timeout) can leave the gate except an explicit decision.
 */
export const TRANSITIONS: Readonly<Record<CockpitState, readonly CockpitState[]>> = Object.freeze({
  IDLE: ["CALIBRATING", "TAPPING"],
  CALIBRATING: ["CALIBRATING", "TAPPING", "IDLE"],
  TAPPING: ["RESOLVING", "CALIBRATING", "IDLE"],
  RESOLVING: ["SAFETY_GATE", "TAPPING"],
  SAFETY_GATE: ["DISPATCHED", "ABORTED"],
  DISPATCHED: ["TAPPING", "CALIBRATING", "IDLE"],
  ABORTED: ["TAPPING", "CALIBRATING", "IDLE"],
});

export class IllegalTransitionError extends Error {
  constructor(
    readonly from: CockpitState,
    readonly to: CockpitState,
  ) {
    super(`Illegal state transition ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export function canTransition(from: CockpitState, to: CockpitState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transition(from: CockpitState, to: CockpitState): CockpitState {
  if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
  return to;
}
