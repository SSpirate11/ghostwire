import { DEBOUNCE_MS } from "../morse/calibrator";
import type { NormalizedPulse, SwitchSource } from "./types";

/**
 * Merges raw down/up edges from any switch into clean presses.
 *
 * - One press at a time: a second source pressing while one is held is ignored.
 * - Release debounce: a release followed by a re-press of the same source within
 *   DEBOUNCE_MS is treated as contact chatter and merged into one press.
 * - Press debounce: presses shorter than DEBOUNCE_MS are emitted with `bounced: true`
 *   so the UI can show them, and downstream logic must drop them.
 *
 * A release is only final once DEBOUNCE_MS has passed, so callers must call tick().
 */
export class PulseNormalizer {
  private pressStart: number | null = null;
  private releaseAt: number | null = null;
  private source: SwitchSource | null = null;

  constructor(
    private readonly emit: (pulse: NormalizedPulse) => void,
    private readonly debounceMs: number = DEBOUNCE_MS,
  ) {}

  /** True while a press is held (including the brief release-debounce window). */
  get isDown(): boolean {
    return this.pressStart !== null && this.releaseAt === null;
  }

  get heldSince(): number | null {
    return this.isDown ? this.pressStart : null;
  }

  get activeSource(): SwitchSource | null {
    return this.pressStart !== null ? this.source : null;
  }

  down(source: SwitchSource, t: number): void {
    if (this.pressStart !== null && this.releaseAt === null) return; // already held
    if (this.releaseAt !== null) {
      if (source === this.source && t - this.releaseAt < this.debounceMs) {
        this.releaseAt = null; // chatter: the press never really ended
        return;
      }
      this.finalize();
    }
    this.pressStart = t;
    this.source = source;
  }

  up(source: SwitchSource, t: number): void {
    if (this.pressStart === null || this.releaseAt !== null || source !== this.source) return;
    this.releaseAt = Math.max(t, this.pressStart);
  }

  tick(now: number): void {
    if (this.releaseAt !== null && now - this.releaseAt >= this.debounceMs) this.finalize();
  }

  /** Drop any in-progress press without emitting it (e.g. the switch was disabled). */
  cancel(): void {
    this.pressStart = null;
    this.releaseAt = null;
    this.source = null;
  }

  private finalize(): void {
    if (this.pressStart === null || this.releaseAt === null || this.source === null) return;
    const durationMs = this.releaseAt - this.pressStart;
    const pulse: NormalizedPulse = {
      start: this.pressStart,
      end: this.releaseAt,
      durationMs,
      source: this.source,
      bounced: durationMs < this.debounceMs,
    };
    this.cancel();
    this.emit(pulse);
  }
}
