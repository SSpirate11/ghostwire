import { candidatesForPrefix, decodeChar, PROSIGNS, type MorseSymbol } from "./codes";
import type { AdaptiveCalibrator } from "./calibrator";
import { matchShorthand, MAX_SHORTHAND_LETTERS, type ShorthandMatch } from "./shorthand";

export type DecoderMode = "shorthand" | "full";

export interface Press {
  /** Press start, ms on a monotonic clock. */
  start: number;
  /** Press end, ms on the same clock. */
  end: number;
}

export type SubmitTrigger = "shorthand-exact" | "shorthand-pause" | "shorthand-max" | "end-of-message";

export interface Submission {
  mode: DecoderMode;
  /** Shorthand letters ("SR") or the decoded Full Morse text ("NEED WATER"). */
  text: string;
  /** Spaced Morse of what was entered ("... .-."). Words separated by " / ". */
  morse: string;
  /** Intentional presses used, including corrections. Bounces are not counted. */
  taps: number;
  trigger: SubmitTrigger;
}

export type DecoderEvent =
  | { type: "bounce"; durationMs: number }
  | { type: "symbol"; symbol: MorseSymbol; pending: string; durationMs: number }
  | { type: "letter"; char: string; code: string }
  | { type: "invalid-letter"; code: string }
  | { type: "space" }
  | { type: "backspace"; removed: "symbols" | "letter" | "nothing" }
  | { type: "clear" }
  | { type: "submit"; submission: Submission };

export interface DecoderSnapshot {
  mode: DecoderMode;
  pending: string;
  /** Character the pending symbols would decode to right now, if any. */
  preview: string | null;
  candidates: string[];
  text: string;
  morse: string;
  taps: number;
  shorthandMatch: ShorthandMatch | null;
}

interface Entry {
  char: string;
  /** Morse code, or "" for a word space. */
  code: string;
}

/**
 * Turns timed presses into letters, words and submissions, using silence between
 * presses for segmentation. Time is always passed in, so the decoder is fully
 * deterministic and testable without timers.
 */
export class MorseDecoder {
  private pending = "";
  private entries: Entry[] = [];
  private lastRelease: number | null = null;
  private lastPressHadSymbol = false;
  private spaceInserted = true;
  private taps = 0;

  constructor(
    private readonly calibrator: AdaptiveCalibrator,
    private mode: DecoderMode = "shorthand",
    private shorthandCodes: readonly string[] = [],
  ) {}

  setMode(mode: DecoderMode): void {
    if (mode !== this.mode) {
      this.mode = mode;
      this.reset();
    }
  }

  setShorthandCodes(codes: readonly string[]): void {
    this.shorthandCodes = [...codes];
  }

  reset(): void {
    this.pending = "";
    this.entries = [];
    this.lastRelease = null;
    this.lastPressHadSymbol = false;
    this.spaceInserted = true;
    this.taps = 0;
  }

  pushPress(press: Press): DecoderEvent[] {
    const durationMs = press.end - press.start;
    // Commit anything the silence before this press already completed.
    // If that submits, the reset decoder treats this press as the start of a new sequence.
    const events = this.tick(press.start);

    const cls = this.calibrator.classify(durationMs);
    if (cls === "bounce") {
      events.push({ type: "bounce", durationMs });
      return events;
    }

    this.taps += 1;
    const gap = this.lastRelease === null ? null : press.start - this.lastRelease;
    this.lastRelease = press.end;

    if (cls === "long") {
      this.lastPressHadSymbol = false;
      events.push(this.backspace());
      return events;
    }

    if (this.pending && gap !== null && this.lastPressHadSymbol) this.calibrator.observeIntraGap(gap);
    this.calibrator.observePress(durationMs, cls);
    this.pending += cls;
    this.lastPressHadSymbol = true;
    events.push({ type: "symbol", symbol: cls, pending: this.pending, durationMs });

    // Longer than any ITU code or prosign: cannot become valid, drop it now.
    if (this.pending.length > PROSIGNS.ERROR.length) {
      events.push({ type: "invalid-letter", code: this.pending });
      this.pending = "";
    }
    return events;
  }

  /** Advance time with no press. Call regularly (e.g. every animation frame). */
  tick(now: number): DecoderEvent[] {
    const events: DecoderEvent[] = [];
    if (this.lastRelease === null) return events;
    const profile = this.calibrator.profile;
    if (!profile) return events;
    const silence = now - this.lastRelease;

    if (this.pending && silence >= profile.letterGapMs) {
      events.push(...this.commitLetter());
      if (events.some((e) => e.type === "submit")) return events;
    }

    if (!this.pending && this.entries.length && silence >= profile.wordGapMs && !this.spaceInserted) {
      this.spaceInserted = true;
      if (this.mode === "full") {
        this.entries.push({ char: " ", code: "" });
        events.push({ type: "space" });
      } else {
        events.push(this.submit("shorthand-pause"));
      }
    }
    return events;
  }

  snapshot(): DecoderSnapshot {
    const text = this.text();
    return {
      mode: this.mode,
      pending: this.pending,
      preview: this.pending ? decodeChar(this.pending) : null,
      candidates: candidatesForPrefix(this.pending),
      text,
      morse: this.morse(),
      taps: this.taps,
      shorthandMatch: this.mode === "shorthand" && text ? matchShorthand(text, this.shorthandCodes) : null,
    };
  }

  private commitLetter(): DecoderEvent[] {
    const code = this.pending;
    this.pending = "";
    this.lastPressHadSymbol = false;

    if (code === PROSIGNS.ERROR) {
      this.entries = [];
      this.spaceInserted = true;
      return [{ type: "clear" }];
    }
    if (this.mode === "full" && code === PROSIGNS.END_OF_MESSAGE) {
      if (!this.text().trim()) return [{ type: "invalid-letter", code }];
      return [this.submit("end-of-message")];
    }

    const char = decodeChar(code);
    if (!char) return [{ type: "invalid-letter", code }];
    this.entries.push({ char, code });
    this.spaceInserted = false;
    const events: DecoderEvent[] = [{ type: "letter", char, code }];

    if (this.mode === "shorthand") {
      const match = matchShorthand(this.text(), this.shorthandCodes);
      if (match.status === "exact") events.push(this.submit("shorthand-exact"));
      else if (this.entries.length >= MAX_SHORTHAND_LETTERS) events.push(this.submit("shorthand-max"));
    }
    return events;
  }

  private backspace(): DecoderEvent {
    if (this.pending) {
      this.pending = "";
      return { type: "backspace", removed: "symbols" };
    }
    while (this.entries.length && this.entries[this.entries.length - 1]!.code === "") this.entries.pop();
    if (this.entries.length) {
      this.entries.pop();
      this.spaceInserted = this.entries.length === 0;
      return { type: "backspace", removed: "letter" };
    }
    return { type: "backspace", removed: "nothing" };
  }

  private submit(trigger: SubmitTrigger): DecoderEvent {
    const submission: Submission = {
      mode: this.mode,
      text: this.text().trim(),
      morse: this.morse(),
      taps: this.taps,
      trigger,
    };
    this.reset();
    return { type: "submit", submission };
  }

  private text(): string {
    return this.entries.map((e) => e.char).join("");
  }

  private morse(): string {
    const words: string[][] = [[]];
    for (const e of this.entries) {
      if (e.code === "") words.push([]);
      else words[words.length - 1]!.push(e.code);
    }
    return words
      .filter((w) => w.length)
      .map((w) => w.join(" "))
      .join(" / ");
  }
}
