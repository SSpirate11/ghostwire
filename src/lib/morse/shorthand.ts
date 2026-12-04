/** Shorthand codes are 2-4 letters; at 4 letters the sequence always submits. */
export const MIN_SHORTHAND_LETTERS = 2;
export const MAX_SHORTHAND_LETTERS = 4;

export type ShorthandMatch =
  /** Matches a code and no longer code starts with it: resolve immediately. */
  | { status: "exact"; code: string }
  /** Matches a code, but a longer code also starts with it: wait for a pause. */
  | { status: "exact-ambiguous"; code: string; longer: string[] }
  /** Not a code yet, but one or more codes start with it. */
  | { status: "prefix"; candidates: string[] }
  | { status: "none" };

export function normalizeShorthandCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function matchShorthand(letters: string, codes: readonly string[]): ShorthandMatch {
  const typed = normalizeShorthandCode(letters);
  if (!typed) return { status: "none" };
  const normalized = codes.map(normalizeShorthandCode).filter(Boolean);
  const longer = normalized.filter((c) => c.length > typed.length && c.startsWith(typed));
  if (normalized.includes(typed)) {
    return longer.length ? { status: "exact-ambiguous", code: typed, longer } : { status: "exact", code: typed };
  }
  return longer.length ? { status: "prefix", candidates: longer } : { status: "none" };
}
