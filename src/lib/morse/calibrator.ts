import type { MorseSymbol } from "./codes";

/**
 * Presses shorter than this are mechanical bounce or tremor jitter, never intent.
 * This is a noise floor, not a dot/dash boundary: the boundary is always learned.
 */
export const DEBOUNCE_MS = 35;

/** The 3-tap calibration prompt: short, long, short (the letter R). */
export const CALIBRATION_PATTERN: readonly MorseSymbol[] = Object.freeze([".", "-", "."]);

/** Minimum dash/dot ratio we accept as a clear distinction during calibration. */
export const MIN_DASH_DOT_RATIO = 1.5;

/** Exponential moving average weight for live adaptation after calibration. */
export const ADAPT_RATE = 0.2;

/** Pulses within this fraction of the threshold are too ambiguous to learn from. */
export const AMBIGUITY_BAND = 0.15;

const LETTER_GAP_MIN_MS = 300;
const LETTER_GAP_MAX_MS = 3000;
const LONG_HOLD_MIN_MS = 1000;
const LONG_HOLD_MAX_MS = 5000;

export interface TimingProfile {
  /** Learned typical dot press, ms. */
  dotMs: number;
  /** Learned typical dash press, ms. */
  dashMs: number;
  /** Personal dot/dash boundary, ms (geometric mean of dot and dash). */
  thresholdMs: number;
  /** Learned typical pause between symbols inside one letter, ms. */
  intraGapMs: number;
  /** Silence after which the pending symbols commit as a letter, ms. */
  letterGapMs: number;
  /** Silence after which a word break is inserted (Full Morse) or shorthand is submitted, ms. */
  wordGapMs: number;
  /** Presses at least this long are a "long hold" (backspace), ms. */
  longHoldMs: number;
  /** Number of live adaptations applied since calibration. */
  adaptations: number;
  calibratedAt: number;
}

export type PulseClass = MorseSymbol | "long" | "bounce";

export type CalibrationStep =
  | { status: "ignored"; reason: string; index: number }
  | { status: "accepted"; index: number; expected: MorseSymbol }
  | { status: "retry"; reason: string; index: 0 }
  | { status: "complete"; profile: TimingProfile; index: 3 };

export function isBounce(durationMs: number): boolean {
  return durationMs < DEBOUNCE_MS;
}

/**
 * Dot/dash boundary. Press durations scale multiplicatively with a person's speed,
 * so the midpoint in log space (the geometric mean) separates them better than the
 * arithmetic midpoint, especially for slow, tremor-affected presses.
 */
export function computeThreshold(dotMs: number, dashMs: number): number {
  return Math.sqrt(dotMs * dashMs);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Derive all gap and hold timings from the learned press and gap statistics. */
export function deriveProfile(
  dotMs: number,
  dashMs: number,
  intraGapMs: number,
  meta: { adaptations: number; calibratedAt: number },
): TimingProfile {
  const thresholdMs = computeThreshold(dotMs, dashMs);
  const letterGapMs = clamp(Math.max(thresholdMs * 2.5, intraGapMs * 2.5), LETTER_GAP_MIN_MS, LETTER_GAP_MAX_MS);
  const wordGapMs = letterGapMs * 2.2;
  const longHoldMs = clamp(Math.max(dashMs * 2.5, thresholdMs * 4), LONG_HOLD_MIN_MS, LONG_HOLD_MAX_MS);
  return {
    dotMs: Math.round(dotMs),
    dashMs: Math.round(dashMs),
    thresholdMs: Math.round(thresholdMs),
    intraGapMs: Math.round(intraGapMs),
    letterGapMs: Math.round(letterGapMs),
    wordGapMs: Math.round(wordGapMs),
    longHoldMs: Math.round(longHoldMs),
    adaptations: meta.adaptations,
    calibratedAt: meta.calibratedAt,
  };
}

export function isValidProfile(value: unknown): value is TimingProfile {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  const nums = ["dotMs", "dashMs", "thresholdMs", "intraGapMs", "letterGapMs", "wordGapMs", "longHoldMs"];
  if (!nums.every((k) => typeof p[k] === "number" && Number.isFinite(p[k]) && (p[k] as number) > 0)) return false;
  return (p.dashMs as number) >= (p.dotMs as number) * MIN_DASH_DOT_RATIO * 0.9;
}

/**
 * Learns a person's dot/dash boundary from three taps (short, long, short),
 * then keeps adapting it from confidently classified presses.
 */
export class AdaptiveCalibrator {
  private taps: number[] = [];
  private gaps: number[] = [];
  private current: TimingProfile | null;

  constructor(profile: TimingProfile | null = null) {
    this.current = profile && isValidProfile(profile) ? { ...profile } : null;
  }

  get profile(): TimingProfile | null {
    return this.current;
  }

  get isCalibrated(): boolean {
    return this.current !== null;
  }

  /** Number of accepted calibration taps so far (0-2 while calibrating). */
  get calibrationProgress(): number {
    return this.taps.length;
  }

  /** Replace the profile with a saved one (ignored if invalid). */
  restore(profile: TimingProfile | null): boolean {
    if (!profile || !isValidProfile(profile)) return false;
    this.current = { ...profile };
    this.taps = [];
    this.gaps = [];
    return true;
  }

  /** Discard the learned profile and start a new 3-tap calibration. */
  beginCalibration(): void {
    this.taps = [];
    this.gaps = [];
    this.current = null;
  }

  /**
   * Feed one calibration press.
   * @param durationMs press length
   * @param gapBeforeMs silence since the previous calibration press, if any
   */
  addCalibrationTap(durationMs: number, gapBeforeMs?: number): CalibrationStep {
    const index = this.taps.length;
    if (isBounce(durationMs)) {
      return { status: "ignored", reason: `Ignored ${Math.round(durationMs)}ms bounce (< ${DEBOUNCE_MS}ms)`, index };
    }
    if (index > 0 && gapBeforeMs !== undefined) this.gaps.push(gapBeforeMs);
    this.taps.push(durationMs);

    if (this.taps.length < CALIBRATION_PATTERN.length) {
      return { status: "accepted", index: this.taps.length, expected: CALIBRATION_PATTERN[this.taps.length]! };
    }

    const [dotA, dash, dotB] = this.taps as [number, number, number];
    const gaps = this.gaps;
    this.taps = [];
    this.gaps = [];

    const longestDot = Math.max(dotA, dotB);
    if (dash < longestDot * MIN_DASH_DOT_RATIO) {
      return {
        status: "retry",
        reason: "The middle tap needs to be clearly longer than the other two. Try again: short, LONG, short.",
        index: 0,
      };
    }

    const dotMs = (dotA + dotB) / 2;
    // Calibration gaps include reaction time, so only trust ones in a plausible range.
    const plausibleGaps = gaps.filter((g) => g > 0 && g < 2000);
    const intraGapMs = plausibleGaps.length
      ? clamp(plausibleGaps.reduce((a, b) => a + b, 0) / plausibleGaps.length, dotMs, 1500)
      : dotMs * 1.5;

    this.current = deriveProfile(dotMs, dash, intraGapMs, { adaptations: 0, calibratedAt: Date.now() });
    return { status: "complete", profile: this.current, index: 3 };
  }

  /** Classify a press using the personal profile. Throws if not calibrated. */
  classify(durationMs: number): PulseClass {
    const p = this.requireProfile();
    if (isBounce(durationMs)) return "bounce";
    if (durationMs >= p.longHoldMs) return "long";
    return durationMs >= p.thresholdMs ? "-" : ".";
  }

  /**
   * Adapt to a classified press. Ambiguous presses near the boundary are skipped so
   * a single sloppy tap cannot drag the threshold toward itself.
   * @returns true if the profile changed
   */
  observePress(durationMs: number, symbol: MorseSymbol): boolean {
    const p = this.requireProfile();
    if (Math.abs(durationMs - p.thresholdMs) < p.thresholdMs * AMBIGUITY_BAND) return false;

    let dot = p.dotMs;
    let dash = p.dashMs;
    if (symbol === ".") dot = dot * (1 - ADAPT_RATE) + durationMs * ADAPT_RATE;
    else dash = dash * (1 - ADAPT_RATE) + durationMs * ADAPT_RATE;

    if (dash < dot * MIN_DASH_DOT_RATIO) return false;
    this.current = deriveProfile(dot, dash, p.intraGapMs, {
      adaptations: p.adaptations + 1,
      calibratedAt: p.calibratedAt,
    });
    return true;
  }

  /** Adapt the intra-letter pause from a gap that did not end a letter. */
  observeIntraGap(gapMs: number): boolean {
    const p = this.requireProfile();
    if (gapMs <= 0 || gapMs >= p.letterGapMs / 2) return false;
    const intra = p.intraGapMs * (1 - ADAPT_RATE) + gapMs * ADAPT_RATE;
    this.current = deriveProfile(p.dotMs, p.dashMs, intra, {
      adaptations: p.adaptations + 1,
      calibratedAt: p.calibratedAt,
    });
    return true;
  }

  private requireProfile(): TimingProfile {
    if (!this.current) throw new Error("AdaptiveCalibrator: calibrate before classifying presses");
    return this.current;
  }
}
