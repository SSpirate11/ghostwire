import { describe, expect, it } from "vitest";
import {
  AdaptiveCalibrator,
  DEBOUNCE_MS,
  computeThreshold,
  deriveProfile,
  isBounce,
} from "@/lib/morse/calibrator";

function calibrated(): AdaptiveCalibrator {
  const c = new AdaptiveCalibrator();
  expect(c.addCalibrationTap(100).status).toBe("accepted");
  expect(c.addCalibrationTap(300, 120).status).toBe("accepted");
  expect(c.addCalibrationTap(120, 110).status).toBe("complete");
  return c;
}

describe("AdaptiveCalibrator", () => {
  it("uses the geometric mean, never a fixed WPM boundary", () => {
    expect(computeThreshold(100, 400)).toBe(200);
    expect(computeThreshold(225, 900)).toBe(450);
  });

  it("learns from short, long, short and derives personal gaps", () => {
    const c = calibrated();
    expect(c.profile).toMatchObject({ dotMs: 110, dashMs: 300, thresholdMs: 182, adaptations: 0 });
    expect(c.profile!.letterGapMs).toBeGreaterThan(c.profile!.thresholdMs * 2);
    expect(c.profile!.wordGapMs).toBeGreaterThan(c.profile!.letterGapMs);
    expect(c.classify(100)).toBe(".");
    expect(c.classify(300)).toBe("-");
  });

  it("rejects a middle calibration tap that is not clearly longer", () => {
    const c = new AdaptiveCalibrator();
    c.addCalibrationTap(120);
    c.addCalibrationTap(170, 100);
    const result = c.addCalibrationTap(115, 100);
    expect(result.status).toBe("retry");
    expect(c.profile).toBeNull();
  });

  it("filters every pulse shorter than 35ms as tremor bounce", () => {
    const c = calibrated();
    expect(DEBOUNCE_MS).toBe(35);
    expect(isBounce(34.999)).toBe(true);
    expect(isBounce(35)).toBe(false);
    expect(c.classify(20)).toBe("bounce");
  });

  it("adapts only confident presses and keeps dash distinct", () => {
    const c = calibrated();
    const before = c.profile!;
    expect(c.observePress(before.thresholdMs, ".")).toBe(false);
    expect(c.profile).toEqual(before);
    expect(c.observePress(80, ".")).toBe(true);
    expect(c.profile!.dotMs).toBeLessThan(before.dotMs);
    expect(c.profile!.adaptations).toBe(1);
  });

  it("classifies a derived long hold independently of dot and dash", () => {
    const c = new AdaptiveCalibrator(deriveProfile(150, 500, 180, { adaptations: 0, calibratedAt: 1 }));
    expect(c.classify(c.profile!.longHoldMs + 1)).toBe("long");
  });
});
