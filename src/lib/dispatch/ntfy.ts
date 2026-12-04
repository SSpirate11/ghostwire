export const NTFY_DEFAULT_BASE = "https://ntfy.sh";
export const NTFY_APP_URL = "https://ntfy.sh/app";
export const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Random, unguessable-enough per-session topic: ghostwire-<8 chars>. */
export function generateSessionTopic(getRandomValues: (a: Uint8Array) => Uint8Array = (a) => crypto.getRandomValues(a)): string {
  let out = "";
  while (out.length < 8) {
    const bytes = getRandomValues(new Uint8Array(16));
    for (const b of bytes) {
      // Rejection sampling keeps every character equally likely.
      if (b < 252 && out.length < 8) out += ALPHABET[b % 36];
    }
  }
  return `ghostwire-${out}`;
}

/** Opening this URL in a browser shows the ntfy web app subscribed to the topic. */
export function receiverUrl(topic: string, base: string = NTFY_DEFAULT_BASE): string {
  return `${base.replace(/\/+$/, "")}/${encodeURIComponent(topic)}`;
}

export interface NtfyMessage {
  topic: string;
  title: string;
  message: string;
  priority: number;
  tags: string[];
}

/** HTTP header values must be ASCII; strip everything else. */
export function asciiHeaderValue(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, "").trim().slice(0, 250);
}

export function buildNtfyRequest(msg: NtfyMessage, base: string = NTFY_DEFAULT_BASE): { url: string; init: RequestInit } {
  if (!TOPIC_RE.test(msg.topic)) throw new Error(`Invalid ntfy topic "${msg.topic}"`);
  const priority = Math.min(5, Math.max(1, Math.round(msg.priority)));
  return {
    url: receiverUrl(msg.topic, base),
    init: {
      method: "POST",
      headers: {
        Title: asciiHeaderValue(msg.title) || "GhostWire",
        Priority: String(priority),
        Tags: msg.tags.map(asciiHeaderValue).filter(Boolean).join(","),
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: msg.message,
    },
  };
}

export interface NtfySendResult {
  ok: boolean;
  status: number;
  id?: string;
  error?: string;
}

export async function sendNtfy(
  msg: NtfyMessage,
  opts: { base?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<NtfySendResult> {
  const { url, init } = buildNtfyRequest(msg, opts.base);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 6000);
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, { ...init, signal: ctrl.signal });
    let id: string | undefined;
    try {
      id = ((await res.json()) as { id?: string }).id;
    } catch {
      id = undefined;
    }
    return res.ok ? { ok: true, status: res.status, id } : { ok: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err) {
    const error = err instanceof Error ? (err.name === "AbortError" ? "timed out" : err.message) : String(err);
    return { ok: false, status: 0, error };
  } finally {
    clearTimeout(timer);
  }
}
