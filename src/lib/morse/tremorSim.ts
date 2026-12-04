import { computeThreshold } from "./calibrator";
import { CALIBRATION_PATTERN } from "./calibrator";
import { encodeText, isMorseCode, type MorseSymbol } from "./codes";

/** One simulated switch press, in ms from the start of the replay. */
export interface SimPress {
  downAt: number;
  upAt: number;
  kind: "calibration" | "symbol" | "bounce" | "chatter";
}

export interface TremorOptions {
  /** Seed for the deterministic PRNG. Same seed, same timings. */
  seed?: number;
  /** Typical dot press, ms. */
  dotMs?: number;
  /** Typical dash press, ms. */
  dashMs?: number;
  /** Relative timing jitter, 0-0.35. 0.22 means up to ±22% per press. */
  jitter?: number;
  /** Probability (0-1) of a sub-35ms bounce before a press or chatter after it. */
  bounceProbability?: number;
  /** Prefix the sequence with the 3-tap · — · calibration. */
  includeCalibration?: boolean;
  /** Override the pause between symbols inside a letter, ms. */
  intraGapMs?: number;
  /** Override the pause between letters, ms. */
  letterGapMs?: number;
}

export interface TremorSequence {
  presses: SimPress[];
  /** Spaced Morse that was simulated, e.g. "... .-.". */
  morse: string;
  bounces: number;
  totalMs: number;
  settings: Required<Omit<TremorOptions, "intraGapMs" | "letterGapMs">> & { intraGapMs: number; letterGapMs: number };
}

/** Small, fast, seedable PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Accept "S R", "SOS" or raw Morse ("... .-."), return spaced Morse. */
export function toMorse(input: string): string {
  const trimmed = input.trim();
  if (isMorseCode(trimmed.replace(/[\s/]/g, ""))) return trimmed.replace(/\s+/g, " ");
  // Letters typed with spaces ("S R") are one shorthand word, not separate words.
  return encodeText(trimmed.replace(/\s+/g, ""));
}

/**
 * Generate realistic jittered press timings for a Morse sequence, as a person with
 * tremor might produce: uneven press lengths, uneven pauses, occasional contact
 * bounces (< 35 ms) and release chatter. Gaps are chosen so that the sequence decodes
 * correctly with the profile the calibration taps produce.
 */
export function generateTremorTaps(input: string, options: TremorOptions = {}): TremorSequence {
  const dotMs = options.dotMs ?? 170;
  const dashMs = options.dashMs ?? 520;
  const jitter = Math.min(0.35, Math.max(0, options.jitter ?? 0.22));
  const bounceProbability = Math.min(1, Math.max(0, options.bounceProbability ?? 0.15));
  const seed = options.seed ?? 1844;
  const includeCalibration = options.includeCalibration ?? true;
  const rand = mulberry32(seed);
  // Triangular distribution in [-1, 1]: most presses near typical, a few at the edges.
  const wobble = () => rand() + rand() - 1;
  const vary = (ms: number, amount = jitter) => Math.max(45, Math.round(ms * (1 + wobble() * amount)));

  const threshold = computeThreshold(dotMs, dashMs);
  const intraGapMs = options.intraGapMs ?? Math.round(dotMs * 1.3);
  // Must clear the decoder's derived letter gap (2.5 × max(threshold, intra gap)) with margin.
  const letterGapMs = options.letterGapMs ?? Math.round(Math.max(threshold, intraGapMs) * 2.5 * 1.7);

  const morse = toMorse(input);
  const presses: SimPress[] = [];
  let t = 0;
  let bounces = 0;

  const press = (symbol: MorseSymbol, kind: SimPress["kind"]) => {
    if (rand() < bounceProbability) {
      const b = 8 + Math.round(rand() * 17); // 8-25 ms contact bounce
      presses.push({ downAt: t, upAt: t + b, kind: "bounce" });
      bounces++;
      t += b + 45 + Math.round(rand() * 30);
    }
    const length = vary(symbol === "." ? dotMs : dashMs);
    presses.push({ downAt: t, upAt: t + length, kind });
    t += length;
    if (rand() < bounceProbability / 2) {
      // Release chatter: re-contact within the debounce window, merged by the normalizer.
      const gap = 6 + Math.round(rand() * 12);
      const blip = 4 + Math.round(rand() * 10);
      presses.push({ downAt: t + gap, upAt: t + gap + blip, kind: "chatter" });
      t += gap + blip;
    }
  };

  if (includeCalibration) {
    CALIBRATION_PATTERN.forEach((symbol, i) => {
      if (i > 0) t += vary(intraGapMs * 1.2, jitter / 2);
      press(symbol, "calibration");
    });
    t += 900;
  }

  const letters = morse.split(" ").filter((c) => c && c !== "/");
  letters.forEach((code, li) => {
    if (li > 0) t += vary(letterGapMs, 0.1);
    [...code].forEach((symbol, si) => {
      if (si > 0) t += vary(intraGapMs, jitter / 2);
      press(symbol as MorseSymbol, "symbol");
    });
  });

  return {
    presses,
    morse,
    bounces,
    totalMs: t,
    settings: { seed, dotMs, dashMs, jitter, bounceProbability, includeCalibration, intraGapMs, letterGapMs },
  };
}
