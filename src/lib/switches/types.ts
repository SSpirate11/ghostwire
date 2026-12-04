export type SwitchSource = "keyboard" | "pointer" | "mic" | "blink" | "simulated";

export type EdgeType = "down" | "up";

/** Every switch driver reports raw edges with a monotonic timestamp (performance.now()). */
export type EdgeSink = (type: EdgeType, t: number) => void;

export interface NormalizedPulse {
  start: number;
  end: number;
  durationMs: number;
  source: SwitchSource;
  /** True when the press was shorter than the debounce floor and must be ignored. */
  bounced: boolean;
}
