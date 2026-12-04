/**
 * Optional webcam blink switch. This module is only imported after the user turns the
 * blink toggle on, and it in turn lazy-loads MediaPipe (WASM + face model fetched from
 * the jsDelivr and Google Storage CDNs). Nothing camera-related loads by default.
 */
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import type { EdgeSink } from "./types";

const MEDIAPIPE_VERSION = "1.2.3";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** Eye-closure score (0-1) above which the eyes count as closed. */
export const BLINK_CLOSED_SCORE = 0.5;
/**
 * Natural involuntary blinks last roughly 100-150ms. A closure must persist this long
 * before it counts as a deliberate press; the press is then back-dated to closure start.
 */
export const DELIBERATE_BLINK_MS = 200;

export interface BlinkStatus {
  phase: "loading" | "running" | "no-face" | "error" | "stopped";
  score: number;
  error?: string;
}

/** Pure edge logic, separated from the camera for testing. */
export class BlinkEdgeDetector {
  private closedSince: number | null = null;
  private pressed = false;

  feed(score: number, t: number): { type: "down" | "up"; t: number } | null {
    const closed = score >= BLINK_CLOSED_SCORE;
    if (closed) {
      if (this.closedSince === null) this.closedSince = t;
      if (!this.pressed && t - this.closedSince >= DELIBERATE_BLINK_MS) {
        this.pressed = true;
        return { type: "down", t: this.closedSince };
      }
      return null;
    }
    this.closedSince = null;
    if (this.pressed) {
      this.pressed = false;
      return { type: "up", t };
    }
    return null;
  }

  release(t: number): { type: "up"; t: number } | null {
    this.closedSince = null;
    if (!this.pressed) return null;
    this.pressed = false;
    return { type: "up", t };
  }
}

export class BlinkSwitch {
  private landmarker: FaceLandmarker | null = null;
  private stream: MediaStream | null = null;
  private raf: number | null = null;
  private lastVideoTime = -1;
  /** Incrementing token cancels every async continuation from an older start(). */
  private runId = 0;
  private readonly edges = new BlinkEdgeDetector();

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly sink: EdgeSink,
    private readonly onStatus: (status: BlinkStatus) => void,
  ) {}

  async start(): Promise<void> {
    const run = ++this.runId;
    this.onStatus({ phase: "loading", score: 0 });
    try {
      const [{ FilesetResolver, FaceLandmarker }, stream] = await Promise.all([
        import("@mediapipe/tasks-vision"),
        navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: "user" } }),
      ]);
      if (run !== this.runId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      if (run !== this.runId) return;

      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const landmarker = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: true,
      });
      if (run !== this.runId) {
        landmarker.close();
        return;
      }
      this.landmarker = landmarker;
      this.loop();
    } catch (err) {
      // Disabling while permission/model loading is pending is a clean cancellation,
      // not an error, and may never resurrect the camera afterward.
      if (run !== this.runId) return;
      this.stop();
      this.onStatus({ phase: "error", score: 0, error: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  stop(): void {
    this.runId += 1;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    const up = this.edges.release(performance.now());
    if (up) this.sink(up.type, up.t);
    this.landmarker?.close();
    this.landmarker = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.onStatus({ phase: "stopped", score: 0 });
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.landmarker || this.video.readyState < 2 || this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;
    const now = performance.now();
    const result = this.landmarker.detectForVideo(this.video, now);
    const categories = result.faceBlendshapes[0]?.categories;
    if (!categories) {
      const up = this.edges.release(now);
      if (up) this.sink(up.type, up.t);
      this.onStatus({ phase: "no-face", score: 0 });
      return;
    }
    const left = categories.find((c) => c.categoryName === "eyeBlinkLeft")?.score ?? 0;
    const right = categories.find((c) => c.categoryName === "eyeBlinkRight")?.score ?? 0;
    const score = (left + right) / 2;
    const edge = this.edges.feed(score, now);
    if (edge) this.sink(edge.type, edge.t);
    this.onStatus({ phase: "running", score });
  };
}
