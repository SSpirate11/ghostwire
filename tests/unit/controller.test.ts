import { describe, expect, it, vi } from "vitest";
import { deriveProfile } from "@/lib/morse/calibrator";
import { GhostWireController } from "@/lib/engine/controller";
import type { Submission } from "@/lib/morse/decoder";

const profile = deriveProfile(179, 530, 244, { adaptations: 0, calibratedAt: 1 });

describe("GhostWireController held-switch timing", () => {
  it("does not count a held dash as silence or split R into E N", async () => {
    let now = 0;
    const resolve = vi.fn(async (submission: Submission) => {
      void submission;
      return { ok: false as const, reason: "NO_MATCH" as const, message: "test complete" };
    });
    const controller = new GhostWireController({
      initialProfile: profile,
      now: () => now,
      resolve,
      dispatch: vi.fn(),
    });
    controller.setShorthandCodes(["SR"]);

    const press = (duration: number, gap = profile.intraGapMs) => {
      now += gap;
      controller.edge("keyboard", "down", now);
      now += duration;
      // A slow dash plus its preceding gap is longer than letterGap. It must not
      // commit while the switch is physically down.
      controller.tick(now);
      controller.edge("keyboard", "up", now);
      now += 35;
      controller.tick(now);
    };
    const commitLetter = () => {
      now += profile.letterGapMs + 20;
      controller.tick(now);
    };

    // S (...)
    press(profile.dotMs, 0);
    press(profile.dotMs);
    press(profile.dotMs);
    commitLetter();
    expect(controller.getSnapshot().decoder.text).toBe("S");

    // R (.-.) — the dash itself is long enough to expose the old bug.
    press(profile.dotMs, 80);
    press(profile.dashMs);
    press(profile.dotMs);
    commitLetter();
    await Promise.resolve();

    expect(resolve).toHaveBeenCalledOnce();
    expect(resolve.mock.calls[0]![0]).toMatchObject({ text: "SR", morse: "... .-.", taps: 6 });
  });
});
