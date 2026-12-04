import type { EdgeSink } from "./types";

export const MIC_CALIBRATION_MS = 2000;
export const DEFAULT_MARGIN_DB = 12;
export const HYSTERESIS_DB = 4;
const SILENCE_DB = -100;

export function rmsToDb(samples: Float32Array): number {
  if (samples.length === 0) return SILENCE_DB;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    sum += s * s;
  }
  const rms = Math.sqrt(sum / samples.length);
  return rms > 0 ? Math.max(SILENCE_DB, 20 * Math.log10(rms)) : SILENCE_DB;
}

export interface MicThresholds {
  floorDb: number;
  onDb: number;
  offDb: number;
}

/**
 * Pure breath/hum detector: learns the ambient noise floor, then turns a stream of
 * dBFS levels into down/up edges with hysteresis so a wavering hum stays "down".
 */
export class BreathDetector {
  private samples: number[] = [];
  private thresholds: MicThresholds | null = null;
  private active = false;

  constructor(private marginDb: number = DEFAULT_MARGIN_DB) {}

  get current(): MicThresholds | null {
    return this.thresholds;
  }

  get isActive(): boolean {
    return this.active;
  }

  beginCalibration(): void {
    this.samples = [];
    this.thresholds = null;
    this.active = false;
  }

  addCalibrationSample(db: number): void {
    this.samples.push(db);
  }

  /** Uses the 90th percentile so a brief cough during calibration does not dominate. */
  finishCalibration(): MicThresholds {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const floorDb = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]! : -60;
    this.samples = [];
    this.thresholds = this.derive(floorDb);
    return this.thresholds;
  }

  setMargin(marginDb: number): void {
    this.marginDb = marginDb;
    if (this.thresholds) this.thresholds = this.derive(this.thresholds.floorDb);
  }

  /** Returns an edge when the level crosses the on/off thresholds. */
  feed(db: number): "down" | "up" | null {
    if (!this.thresholds) return null;
    if (!this.active && db >= this.thresholds.onDb) {
      this.active = true;
      return "down";
    }
    if (this.active && db < this.thresholds.offDb) {
      this.active = false;
      return "up";
    }
    return null;
  }

  private derive(floorDb: number): MicThresholds {
    const onDb = floorDb + this.marginDb;
    return { floorDb, onDb, offDb: onDb - HYSTERESIS_DB };
  }
}

export interface MicStatus {
  phase: "starting" | "calibrating" | "listening" | "error" | "stopped";
  db: number;
  thresholds: MicThresholds | null;
  active: boolean;
  error?: string;
}

/**
 * Microphone breath/hum switch using a WebAudio AnalyserNode.
 * A short puff or hum becomes a short press (dot); a sustained hum a long press (dash).
 */
export class MicSwitch {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private buffer: Float32Array<ArrayBuffer> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private calibratingUntil = 0;
  private readonly detector: BreathDetector;
  private phase: MicStatus["phase"] = "stopped";

  constructor(
    private readonly sink: EdgeSink,
    private readonly onStatus: (status: MicStatus) => void,
    marginDb = DEFAULT_MARGIN_DB,
  ) {
    this.detector = new BreathDetector(marginDb);
  }

  async start(): Promise<void> {
    this.setPhase("starting", SILENCE_DB);
    try {
      // Noise suppression and AGC would erase quiet breath sounds, so turn them off.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512; // ~10ms window at 48kHz
      src.connect(this.analyser);
      this.buffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
      this.recalibrate();
      this.timer = setInterval(() => this.poll(), 10);
    } catch (err) {
      this.stop();
      const message = err instanceof Error ? err.message : String(err);
      this.onStatus({ phase: "error", db: SILENCE_DB, thresholds: null, active: false, error: message });
      throw err;
    }
  }

  /** Re-learn the ambient noise floor over the next 2 seconds. Stay quiet meanwhile. */
  recalibrate(): void {
    if (this.detector.isActive) this.sink("up", performance.now());
    this.detector.beginCalibration();
    this.calibratingUntil = performance.now() + MIC_CALIBRATION_MS;
    this.phase = "calibrating";
  }

  setMargin(marginDb: number): void {
    this.detector.setMargin(marginDb);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.detector.isActive) this.sink("up", performance.now());
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.analyser = null;
    this.setPhase("stopped", SILENCE_DB);
  }

  private poll(): void {
    if (!this.analyser || !this.buffer) return;
    this.analyser.getFloatTimeDomainData(this.buffer);
    const db = rmsToDb(this.buffer);
    const now = performance.now();

    if (this.phase === "calibrating") {
      this.detector.addCalibrationSample(db);
      if (now >= this.calibratingUntil) {
        this.detector.finishCalibration();
        this.phase = "listening";
      }
    } else {
      const edge = this.detector.feed(db);
      if (edge) this.sink(edge, now);
    }
    this.setPhase(this.phase, db);
  }

  private setPhase(phase: MicStatus["phase"], db: number): void {
    this.phase = phase;
    this.onStatus({ phase, db, thresholds: this.detector.current, active: this.detector.isActive });
  }
}
