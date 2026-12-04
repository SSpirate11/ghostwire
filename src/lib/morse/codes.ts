/**
 * ITU-R M.1677-1 International Morse code tables.
 * Symbols are written as "." (dot) and "-" (dash).
 */

export type MorseSymbol = "." | "-";

export const ITU_MORSE: Readonly<Record<string, string>> = Object.freeze({
  A: ".-",
  B: "-...",
  C: "-.-.",
  D: "-..",
  E: ".",
  F: "..-.",
  G: "--.",
  H: "....",
  I: "..",
  J: ".---",
  K: "-.-",
  L: ".-..",
  M: "--",
  N: "-.",
  O: "---",
  P: ".--.",
  Q: "--.-",
  R: ".-.",
  S: "...",
  T: "-",
  U: "..-",
  V: "...-",
  W: ".--",
  X: "-..-",
  Y: "-.--",
  Z: "--..",
  "0": "-----",
  "1": ".----",
  "2": "..---",
  "3": "...--",
  "4": "....-",
  "5": ".....",
  "6": "-....",
  "7": "--...",
  "8": "---..",
  "9": "----.",
  ".": ".-.-.-",
  ",": "--..--",
  "?": "..--..",
  "/": "-..-.",
  "=": "-...-",
  "-": "-....-",
  "@": ".--.-.",
});

/**
 * Procedural signals handled by the decoder before character lookup.
 * AR ("end of message", ITU "+") submits in Full Morse mode.
 * The ITU error signal (8 dots) clears the current message.
 */
export const PROSIGNS = Object.freeze({
  END_OF_MESSAGE: ".-.-.",
  ERROR: "........",
});

const REVERSE: ReadonlyMap<string, string> = new Map(
  Object.entries(ITU_MORSE).map(([char, code]) => [code, char]),
);

export function isMorseCode(value: string): boolean {
  return /^[.-]+$/.test(value);
}

/** Decode one character code (e.g. ".-") or return null if it is not an ITU character. */
export function decodeChar(code: string): string | null {
  return REVERSE.get(code) ?? null;
}

/** Encode one character, or null if it has no ITU code. */
export function encodeChar(char: string): string | null {
  return ITU_MORSE[char.toUpperCase()] ?? null;
}

/**
 * Encode text into spaced Morse. Letters are separated by one space, words by " / ".
 * Characters without an ITU code are skipped.
 */
export function encodeText(text: string): string {
  return text
    .trim()
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) =>
      [...word]
        .map(encodeChar)
        .filter((c): c is string => c !== null)
        .join(" "),
    )
    .filter(Boolean)
    .join(" / ");
}

/**
 * Decode spaced Morse ("... --- ..." with " / " between words).
 * Unknown codes become "?" so the user can see where the error is.
 */
export function decodeText(morse: string): string {
  return morse
    .trim()
    .split(/\s*\/\s*/)
    .map((word) =>
      word
        .split(/\s+/)
        .filter(Boolean)
        .map((code) => decodeChar(code) ?? "?")
        .join(""),
    )
    .join(" ")
    .trim();
}

/** Characters whose code starts with the given symbols. Used for the live letter preview. */
export function candidatesForPrefix(prefix: string, limit = 6): string[] {
  if (!prefix) return [];
  const out: string[] = [];
  for (const [char, code] of Object.entries(ITU_MORSE)) {
    if (code.startsWith(prefix) && /[A-Z0-9]/.test(char)) out.push(char);
  }
  // Shortest completions first: the exact match (if any) leads.
  out.sort((a, b) => (ITU_MORSE[a]?.length ?? 0) - (ITU_MORSE[b]?.length ?? 0) || a.localeCompare(b));
  return out.slice(0, limit);
}
