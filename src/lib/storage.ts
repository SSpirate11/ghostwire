/** Safe Web Storage helpers: never throw (private mode, quota, SSR). */

export function readJson<T>(storage: Storage | undefined, key: string): T | null {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(storage: Storage | undefined, key: string, value: unknown): void {
  try {
    if (value === null) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app keeps working without persistence.
  }
}

export const STORAGE_KEYS = {
  profile: "ghostwire.profile.v1",
  audit: "ghostwire.audit.v1",
  medLog: "ghostwire.medlog.v1",
  muted: "ghostwire.muted",
  topic: "ghostwire.topic",
} as const;

export function browserStorage(kind: "local" | "session"): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return undefined;
  }
}
