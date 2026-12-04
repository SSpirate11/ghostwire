import { afterEach, describe, expect, it, vi } from "vitest";
import { BlinkSwitch, type BlinkStatus } from "@/lib/switches/blinkSwitch";

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: vi.fn() },
  FaceLandmarker: { createFromOptions: vi.fn() },
}));

afterEach(() => vi.unstubAllGlobals());

describe("BlinkSwitch lifecycle", () => {
  it("cannot reactivate a camera after being disabled during startup", async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pendingStream = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => pendingStream) } });

    const video = {
      srcObject: null,
      play: vi.fn().mockResolvedValue(undefined),
      readyState: 0,
      currentTime: 0,
    } as unknown as HTMLVideoElement;
    const statuses: BlinkStatus[] = [];
    const blink = new BlinkSwitch(video, vi.fn(), (status) => statuses.push(status));

    const starting = blink.start();
    blink.stop();
    resolveStream(stream);
    await starting;

    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(video.play).not.toHaveBeenCalled();
    expect(statuses.map((s) => s.phase)).toEqual(["loading", "stopped"]);
  });
});
