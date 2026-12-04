import { describe, expect, it } from "vitest";
import { AdaptiveCalibrator, deriveProfile } from "@/lib/morse/calibrator";
import { decodeChar, decodeText, encodeText, PROSIGNS } from "@/lib/morse/codes";
import { MorseDecoder, type DecoderEvent } from "@/lib/morse/decoder";
import { matchShorthand } from "@/lib/morse/shorthand";

function decoder(mode: "shorthand" | "full", codes: string[] = []): MorseDecoder {
  return new MorseDecoder(
    new AdaptiveCalibrator(deriveProfile(100, 300, 100, { adaptations: 0, calibratedAt: 1 })),
    mode,
    codes,
  );
}

function enterCode(d: MorseDecoder, code: string, start: number): { t: number; events: DecoderEvent[] } {
  const events: DecoderEvent[] = [];
  let t = start;
  for (const symbol of code) {
    const duration = symbol === "." ? 100 : 300;
    events.push(...d.pushPress({ start: t, end: t + duration }));
    t += duration + 100;
  }
  t += 500;
  events.push(...d.tick(t));
  return { t, events };
}

describe("ITU Morse", () => {
  it("round-trips all A-Z and 0-9", () => {
    const text = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    expect(decodeText(encodeText(text))).toBe(text);
    expect(decodeChar("...---...")).toBeNull();
  });

  it("matches shorthand exactly and by prefix", () => {
    const codes = ["SR", "SOS", "MD", "WT"];
    expect(matchShorthand("S", codes)).toEqual({ status: "prefix", candidates: ["SR", "SOS"] });
    expect(matchShorthand("SR", codes)).toEqual({ status: "exact", code: "SR" });
    expect(matchShorthand("ZZ", codes)).toEqual({ status: "none" });
  });

  it("decodes S R and immediately submits the unique shorthand", () => {
    const d = decoder("shorthand", ["SR", "SOS", "MD", "WT"]);
    const a = enterCode(d, "...", 0);
    expect(a.events).toContainEqual({ type: "letter", char: "S", code: "..." });
    const b = enterCode(d, ".-.", a.t + 100);
    const submit = b.events.find((e) => e.type === "submit");
    expect(submit).toMatchObject({
      type: "submit",
      submission: { mode: "shorthand", text: "SR", morse: "... .-.", taps: 6, trigger: "shorthand-exact" },
    });
  });

  it("supports Full Morse long-hold backspace and AR submit", () => {
    const d = decoder("full");
    let a = enterCode(d, ".-", 0); // A
    expect(d.snapshot().text).toBe("A");
    // A long hold removes the committed A.
    const start = a.t + 100;
    expect(d.pushPress({ start, end: start + 1300 })).toContainEqual({ type: "backspace", removed: "letter" });
    expect(d.snapshot().text).toBe("");

    a = enterCode(d, "-...", start + 1500); // B
    const ar = enterCode(d, PROSIGNS.END_OF_MESSAGE, a.t + 100);
    expect(ar.events.find((e) => e.type === "submit")).toMatchObject({
      type: "submit",
      submission: { mode: "full", text: "B", trigger: "end-of-message" },
    });
  });

  it("clears Full Morse text with eight dots", () => {
    const d = decoder("full");
    const a = enterCode(d, ".", 0);
    expect(d.snapshot().text).toBe("E");
    const clear = enterCode(d, PROSIGNS.ERROR, a.t + 100);
    expect(clear.events).toContainEqual({ type: "clear" });
    expect(d.snapshot().text).toBe("");
  });
});
