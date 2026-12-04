import type { ResolveResponse, ResolvedIntent, TapEfficiency } from "../agent/types";
import { AdaptiveCalibrator, type PulseClass, type TimingProfile } from "../morse/calibrator";
import { MorseDecoder, type DecoderEvent, type DecoderMode, type DecoderSnapshot, type Submission } from "../morse/decoder";
import type { SimPress } from "../morse/tremorSim";
import { canTransition, transition, type CockpitState } from "../dispatch/stateMachine";
import { decideGatePress, openGate, type GateConfirmation, type GateTicket } from "../dispatch/safetyGate";
import type { ChannelResult } from "../dispatch/types";
import { PulseNormalizer } from "../switches/pulseNormalizer";
import type { EdgeType, NormalizedPulse, SwitchSource } from "../switches/types";

export interface ControllerSounds {
  press(down: boolean): void;
  confirm(): void;
  abort(): void;
}

export interface ControllerDeps {
  resolve(submission: Submission): Promise<ResolveResponse>;
  dispatch(intent: ResolvedIntent, confirmation: GateConfirmation, ticket: GateTicket): Promise<ChannelResult[]>;
  sounds?: ControllerSounds;
  initialProfile?: TimingProfile | null;
  saveProfile?(profile: TimingProfile): void;
  /** Monotonic clock, injectable for tests. */
  now?: () => number;
  /** Timer functions, injectable for tests. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export type NoticeTone = "info" | "success" | "warn" | "error";
export interface Notice {
  id: number;
  tone: NoticeTone;
  text: string;
}

export type AuditStatus = "dispatching" | "dispatched" | "partial" | "failed" | "aborted";
export interface AuditEntry {
  id: string;
  at: number;
  intentId: string;
  title: string;
  actionType: ResolvedIntent["actionType"];
  status: AuditStatus;
  channels: ChannelResult[];
  efficiency: TapEfficiency;
  resolver: ResolvedIntent["resolver"];
}

export interface CockpitSnapshot {
  state: CockpitState;
  profile: TimingProfile | null;
  calibrationTaps: number;
  decoder: DecoderSnapshot;
  intent: ResolvedIntent | null;
  gate: GateTicket | null;
  lastSubmission: Submission | null;
  notice: Notice | null;
  audit: AuditEntry[];
  keyDown: boolean;
  replaying: boolean;
}

export type ScopeKind = PulseClass | "calibration";
export interface ScopePulse {
  start: number;
  end: number;
  kind: ScopeKind;
  source: SwitchSource;
}

const SCOPE_HISTORY = 48;
const AUDIT_LIMIT = 30;

export class GhostWireController {
  private state: CockpitState = "IDLE";
  private readonly calibrator: AdaptiveCalibrator;
  private readonly decoder: MorseDecoder;
  private readonly normalizer: PulseNormalizer;
  private listeners = new Set<() => void>();
  private snapshot: CockpitSnapshot;
  private intent: ResolvedIntent | null = null;
  private gate: GateTicket | null = null;
  private gateConsumed = false;
  private lastSubmission: Submission | null = null;
  private notice: Notice | null = null;
  private noticeSeq = 0;
  private audit: AuditEntry[] = [];
  private resolveSeq = 0;
  private lastCalibrationRelease: number | null = null;
  private replayTimers: unknown[] = [];
  private readonly scopePulses: ScopePulse[] = [];
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly deps: ControllerDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.calibrator = new AdaptiveCalibrator(deps.initialProfile ?? null);
    this.decoder = new MorseDecoder(this.calibrator, "shorthand");
    this.normalizer = new PulseNormalizer((p) => this.handlePulse(p));
    this.snapshot = this.buildSnapshot();
  }

  // ---------------------------------------------------------------- store API

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): CockpitSnapshot => this.snapshot;

  /** Live data for the oscilloscope, read every animation frame without re-rendering React. */
  scope(): { pulses: readonly ScopePulse[]; heldSince: number | null; profile: TimingProfile | null; now: number } {
    return { pulses: this.scopePulses, heldSince: this.normalizer.heldSince, profile: this.calibrator.profile, now: this.now() };
  }

  // ---------------------------------------------------------------- inputs

  /** Raw edge from any switch driver. */
  edge(source: SwitchSource, type: EdgeType, t: number = this.now()): void {
    const wasDown = this.normalizer.isDown;
    if (type === "down") this.normalizer.down(source, t);
    else this.normalizer.up(source, t);
    const isDown = this.normalizer.isDown;
    if (isDown !== wasDown) {
      this.deps.sounds?.press(isDown);
      this.emit();
    }
  }

  /** Advance timers. Call every animation frame. */
  tick(now: number = this.now()): void {
    this.normalizer.tick(now);
    // A held or release-debouncing switch has already ended the silence gap, even
    // though its complete pulse is not available until key-up. Advancing decoder
    // silence while a slow dash is held can incorrectly commit the previous dot.
    if (this.state === "TAPPING" && this.normalizer.activeSource === null) {
      this.handleDecoderEvents(this.decoder.tick(now));
    }
  }

  // ---------------------------------------------------------------- controls

  startCalibration(): boolean {
    if (!canTransition(this.state, "CALIBRATING")) {
      this.setNotice("warn", "Finish or abort the Safety Gate first.");
      return false;
    }
    this.calibrator.beginCalibration();
    this.decoder.reset();
    this.lastCalibrationRelease = null;
    this.state = transition(this.state, "CALIBRATING");
    this.setNotice("info", "Calibrating: tap short, LONG, short.");
    return true;
  }

  /** Restore a saved Timing Profile (only before the user has started). */
  restoreProfile(profile: TimingProfile | null): boolean {
    if (this.state !== "IDLE" || !this.calibrator.restore(profile)) return false;
    this.emit();
    return true;
  }

  setMode(mode: DecoderMode): boolean {
    if (this.state === "SAFETY_GATE" || this.state === "RESOLVING") return false;
    this.decoder.setMode(mode);
    this.emit();
    this.setNotice("info", mode === "full" ? "Full Morse: end with AR (.-.-.) to send." : "Shorthand mode.");
    return true;
  }

  setShorthandCodes(codes: readonly string[]): void {
    this.decoder.setShorthandCodes(codes);
    this.emit();
  }

  /** Restore a persisted audit feed. */
  hydrateAudit(entries: AuditEntry[]): void {
    this.audit = entries.slice(0, AUDIT_LIMIT);
    this.emit();
  }

  clearAudit(): void {
    this.audit = [];
    this.emit();
  }

  /**
   * Replay simulated presses through the same normalizer as real switches.
   * Refused while resolving or at the Safety Gate, and cancelled when the gate opens:
   * a simulation can bring an intent to the gate, but never past it.
   */
  replay(presses: readonly SimPress[], opts: { recalibrate?: boolean } = {}): boolean {
    if (this.state === "SAFETY_GATE" || this.state === "RESOLVING") {
      this.setNotice("warn", "Demo replay is disabled while the Safety Gate is open.");
      return false;
    }
    this.cancelReplay();
    if (opts.recalibrate) this.startCalibration();
    else if (this.state === "TAPPING") this.decoder.reset();
    const base = this.now() + 150;
    const edges = presses
      .flatMap((p) => [
        { at: base + p.downAt, type: "down" as const },
        { at: base + p.upAt, type: "up" as const },
      ])
      .sort((a, b) => a.at - b.at);
    const last = edges[edges.length - 1]?.at ?? base;
    for (const e of edges) {
      this.replayTimers.push(
        this.setTimer(() => {
          this.edge("simulated", e.type, e.at);
          this.tick(Math.max(this.now(), e.at));
        }, Math.max(0, e.at - this.now())),
      );
    }
    this.replayTimers.push(
      this.setTimer(() => {
        this.replayTimers = [];
        this.emit();
      }, Math.max(0, last - this.now()) + 60),
    );
    this.emit();
    return true;
  }

  cancelReplay(): void {
    if (!this.replayTimers.length) return;
    this.replayTimers.forEach((h) => this.clearTimer(h));
    this.replayTimers = [];
    if (this.normalizer.activeSource === "simulated") this.normalizer.cancel();
    this.emit();
  }

  // ---------------------------------------------------------------- pulse handling

  private handlePulse(pulse: NormalizedPulse): void {
    if (pulse.bounced) {
      this.pushScope(pulse, "bounce");
      this.emit();
      return;
    }

    if (this.state === "IDLE") {
      if (this.calibrator.isCalibrated) {
        this.state = transition(this.state, "TAPPING");
        this.decoder.reset();
      } else {
        this.startCalibration();
      }
    } else if (this.state === "DISPATCHED" || this.state === "ABORTED") {
      this.state = transition(this.state, "TAPPING");
      this.decoder.reset();
      this.gate = null;
    }

    switch (this.state) {
      case "CALIBRATING":
        this.handleCalibrationPulse(pulse);
        break;
      case "TAPPING":
        this.pushScope(pulse, this.calibrator.classify(pulse.durationMs));
        this.handleDecoderEvents(this.decoder.pushPress({ start: pulse.start, end: pulse.end }));
        break;
      case "RESOLVING":
        this.pushScope(pulse, this.calibrator.classify(pulse.durationMs));
        this.setNotice("info", "Still resolving; that press was ignored.");
        break;
      case "SAFETY_GATE":
        this.handleGatePulse(pulse);
        break;
      default:
        break;
    }
    this.emit();
  }

  private handleCalibrationPulse(pulse: NormalizedPulse): void {
    this.pushScope(pulse, "calibration");
    const gap = this.lastCalibrationRelease === null ? undefined : pulse.start - this.lastCalibrationRelease;
    this.lastCalibrationRelease = pulse.end;
    const step = this.calibrator.addCalibrationTap(pulse.durationMs, gap);
    if (step.status === "retry") {
      this.lastCalibrationRelease = null;
      this.setNotice("warn", step.reason);
    } else if (step.status === "ignored") {
      this.setNotice("info", step.reason);
    } else if (step.status === "complete") {
      const p = step.profile;
      this.deps.saveProfile?.(p);
      this.decoder.reset();
      this.state = transition(this.state, "TAPPING");
      this.setNotice("success", `Calibrated: dot ≈ ${p.dotMs} ms, dash ≈ ${p.dashMs} ms, boundary ${p.thresholdMs} ms.`);
    }
  }

  private handleDecoderEvents(events: DecoderEvent[]): void {
    if (!events.length) return;
    for (const e of events) {
      if (e.type === "invalid-letter") this.setNotice("warn", `"${e.code}" is not a Morse letter; discarded.`);
      else if (e.type === "backspace" && e.removed !== "nothing") this.setNotice("info", `Long hold: deleted ${e.removed === "symbols" ? "pending symbols" : "last letter"}.`);
      else if (e.type === "clear") this.setNotice("info", "Error signal (8 dots): cleared.");
      else if (e.type === "submit") {
        this.beginResolve(e.submission);
        break;
      }
    }
    this.emit();
  }

  private beginResolve(submission: Submission): void {
    this.state = transition(this.state, "RESOLVING");
    this.lastSubmission = submission;
    this.intent = null;
    // Persist what live adaptation learned during this sequence.
    if (this.calibrator.profile) this.deps.saveProfile?.(this.calibrator.profile);
    const seq = ++this.resolveSeq;
    this.setNotice("info", `Resolving "${submission.text}"…`);
    this.deps
      .resolve(submission)
      .then((res) => {
        if (seq !== this.resolveSeq || this.state !== "RESOLVING") return;
        if (res.ok) {
          this.intent = res.intent;
          this.gate = openGate(res.intent.id, this.now());
          this.gateConsumed = false;
          this.cancelReplay();
          this.state = transition(this.state, "SAFETY_GATE");
          this.setNotice("warn", "SAFETY GATE: tap DOT to confirm and send, DASH to cancel.");
        } else {
          this.state = transition(this.state, "TAPPING");
          this.setNotice("warn", res.message);
        }
        this.emit();
      })
      .catch((err: unknown) => {
        if (seq !== this.resolveSeq || this.state !== "RESOLVING") return;
        this.state = transition(this.state, "TAPPING");
        this.setNotice("error", `Could not resolve: ${err instanceof Error ? err.message : String(err)}`);
        this.emit();
      });
  }

  private handleGatePulse(pulse: NormalizedPulse): void {
    const cls = this.calibrator.classify(pulse.durationMs);
    this.pushScope(pulse, cls);
    const intent = this.intent;
    const gate = this.gate;
    if (!intent || !gate || this.gateConsumed) return;
    const decision = decideGatePress(gate, pulse, cls);
    if (decision.decision === "ignore") {
      if (decision.reason === "before-arm") this.setNotice("info", "Gate is arming; press ignored. Tap again.");
      return;
    }
    this.gateConsumed = true;
    if (decision.decision === "abort") {
      this.state = transition(this.state, "ABORTED");
      const abortedChannels: ChannelResult[] = [
        { channel: "ntfy", status: "skipped", detail: "Aborted at Safety Gate; push was not sent" },
        ...(intent.plan.ics
          ? [{ channel: "ics" as const, status: "skipped" as const, detail: "Aborted at Safety Gate; calendar file was not exported" }]
          : []),
        ...(intent.plan.webhook
          ? [{ channel: "webhook" as const, status: "skipped" as const, detail: "Aborted at Safety Gate; webhook was not sent" }]
          : []),
        ...(intent.plan.medLog
          ? [{ channel: "medlog" as const, status: "skipped" as const, detail: "Aborted at Safety Gate; dose was not logged" }]
          : []),
      ];
      this.addAudit(intent, "aborted", abortedChannels);
      this.deps.sounds?.abort();
      this.setNotice("info", "Aborted. Nothing was sent.");
      return;
    }
    this.state = transition(this.state, "DISPATCHED");
    const entry = this.addAudit(intent, "dispatching", []);
    this.deps.sounds?.confirm();
    this.setNotice("success", "Confirmed. Dispatching…");
    this.deps
      .dispatch(intent, decision.confirmation, gate)
      .then((channels) => {
        const failed = channels.filter((c) => c.status === "failed").length;
        const status: AuditStatus = failed === 0 ? "dispatched" : failed === channels.length ? "failed" : "partial";
        this.updateAudit(entry.id, { channels, status });
        this.setNotice(status === "dispatched" ? "success" : "warn", status === "dispatched" ? "Dispatched." : "Dispatched with errors; see the audit feed.");
      })
      .catch((err: unknown) => {
        this.updateAudit(entry.id, {
          status: "failed",
          channels: [{ channel: "ntfy", status: "failed", detail: err instanceof Error ? err.message : String(err) }],
        });
        this.setNotice("error", "Dispatch failed; see the audit feed.");
      });
  }

  // ---------------------------------------------------------------- helpers

  private addAudit(intent: ResolvedIntent, status: AuditStatus, channels: ChannelResult[]): AuditEntry {
    const entry: AuditEntry = {
      id: `${intent.id}-${status === "aborted" ? "abort" : "send"}`,
      at: Date.now(),
      intentId: intent.id,
      title: intent.title,
      actionType: intent.actionType,
      status,
      channels,
      efficiency: intent.efficiency,
      resolver: intent.resolver,
    };
    this.audit = [entry, ...this.audit].slice(0, AUDIT_LIMIT);
    return entry;
  }

  private updateAudit(id: string, patch: Partial<AuditEntry>): void {
    this.audit = this.audit.map((e) => (e.id === id ? { ...e, ...patch } : e));
    this.emit();
  }

  private pushScope(pulse: NormalizedPulse, kind: ScopeKind): void {
    this.scopePulses.push({ start: pulse.start, end: pulse.end, kind, source: pulse.source });
    if (this.scopePulses.length > SCOPE_HISTORY) this.scopePulses.splice(0, this.scopePulses.length - SCOPE_HISTORY);
  }

  private setNotice(tone: NoticeTone, text: string): void {
    this.notice = { id: ++this.noticeSeq, tone, text };
  }

  private buildSnapshot(): CockpitSnapshot {
    return {
      state: this.state,
      profile: this.calibrator.profile,
      calibrationTaps: this.calibrator.calibrationProgress,
      decoder: this.decoder.snapshot(),
      intent: this.intent,
      gate: this.gate,
      lastSubmission: this.lastSubmission,
      notice: this.notice,
      audit: this.audit,
      keyDown: this.normalizer.isDown,
      replaying: this.replayTimers.length > 0,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((fn) => fn());
  }
}
