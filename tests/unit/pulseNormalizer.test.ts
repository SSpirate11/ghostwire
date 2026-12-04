import { describe, expect, it } from "vitest";
import { PulseNormalizer } from "@/lib/switches/pulseNormalizer";
import type { NormalizedPulse } from "@/lib/switches/types";

describe("PulseNormalizer", () => {
  it("marks a sub-35ms press as bounce", () => {
    const pulses: NormalizedPulse[] = [];
    const n = new PulseNormalizer((p) => pulses.push(p));
    n.down("keyboard", 100);
    n.up("keyboard", 129);
    n.tick(163);
    expect(pulses).toHaveLength(0);
    n.tick(164);
    expect(pulses[0]).toMatchObject({ durationMs: 29, bounced: true, source: "keyboard" });
  });

  it("merges release chatter when the same source re-presses within 35ms", () => {
    const pulses: NormalizedPulse[] = [];
    const n = new PulseNormalizer((p) => pulses.push(p));
    n.down("pointer", 0);
    n.up("pointer", 100);
    n.down("pointer", 120); // chatter: 20 ms after release
    n.up("pointer", 150);
    n.tick(185);
    expect(pulses).toEqual([{ start: 0, end: 150, durationMs: 150, source: "pointer", bounced: false }]);
  });

  it("ignores a second source while one switch is held", () => {
    const pulses: NormalizedPulse[] = [];
    const n = new PulseNormalizer((p) => pulses.push(p));
    n.down("keyboard", 0);
    n.down("mic", 20);
    n.up("mic", 80);
    n.up("keyboard", 110);
    n.tick(145);
    expect(pulses).toHaveLength(1);
    expect(pulses[0]!.source).toBe("keyboard");
  });
});
