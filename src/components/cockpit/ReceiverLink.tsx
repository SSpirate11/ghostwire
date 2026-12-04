"use client";

import { useState } from "react";
import { NTFY_APP_URL, receiverUrl } from "@/lib/dispatch/ntfy";

export function ReceiverLink({ topic, custom }: { topic: string; custom: boolean }) {
  const [copied, setCopied] = useState(false);
  const url = topic ? receiverUrl(topic) : NTFY_APP_URL;

  const copy = async () => {
    if (!topic) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-phosphor-400/30 bg-phosphor-500/5 px-3 py-2" data-testid="receiver">
      <span className="relative flex size-2.5" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-phosphor-400 opacity-60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-phosphor-400" />
      </span>
      <span className="text-xs text-ash">{custom ? "Push topic" : "Session topic"}</span>
      <code className="font-mono text-sm text-phosphor-200" data-testid="session-topic">
        {topic || "generating…"}
      </code>
      <button
        type="button"
        onClick={copy}
        disabled={!topic}
        className="rounded-md border border-obsidian-500 px-2 py-1 text-xs text-parchment hover:border-phosphor-400/60 disabled:opacity-50"
      >
        {copied ? "Copied" : "Copy link"}
      </button>
      <a
        href={NTFY_APP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-md bg-phosphor-400 px-3 py-1 text-xs font-semibold text-obsidian-950 hover:bg-phosphor-300"
      >
        Open Live Receiver (ntfy.sh/app) ↗
      </a>
    </div>
  );
}
