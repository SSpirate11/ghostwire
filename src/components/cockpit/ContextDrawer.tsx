"use client";

import { useState } from "react";
import type { ContextMemory } from "@/lib/agent/context";

export function ContextDrawer({
  context,
  source,
  warning,
  onSave,
  onReset,
}: {
  context: ContextMemory;
  source: "seed" | "local";
  warning: string | null;
  onSave(next: unknown): string[] | null;
  onReset(): void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const save = () => {
    setSaved(false);
    let value: unknown;
    try {
      value = JSON.parse(draft);
    } catch (err) {
      setErrors([`JSON: ${err instanceof Error ? err.message : "Invalid JSON"}`]);
      return;
    }
    const nextErrors = onSave(value);
    if (nextErrors) {
      setErrors(nextErrors);
      return;
    }
    setErrors([]);
    setSaved(true);
  };

  const reset = () => {
    onReset();
    setErrors([]);
    setSaved(false);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDraft(JSON.stringify(context, null, 2));
          setErrors([]);
          setSaved(false);
          setOpen(true);
        }}
        className="rounded-xl border border-brass-600/60 bg-brass-800/20 px-3 py-2 text-sm text-brass-100 hover:border-brass-300"
      >
        Context Memory <span className="ml-1 text-xs text-ash">({source})</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <section role="dialog" aria-modal="true" aria-labelledby="context-title" className="flex h-full w-full max-w-2xl flex-col border-l border-brass-500/30 bg-obsidian-900 shadow-2xl">
            <header className="flex items-start justify-between gap-4 border-b border-obsidian-600 p-5">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-brass-300">Local and editable</p>
                <h2 id="context-title" className="font-display text-2xl text-brass-100">Context Memory</h2>
                <p className="mt-1 max-w-xl text-sm text-ash">GhostWire may use only these records. Every reference and ID is validated before saving to this browser.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close Context Memory" className="rounded-lg border border-obsidian-500 px-3 py-1.5 text-ash hover:text-parchment">
                Close
              </button>
            </header>
            <div className="flex-1 overflow-auto p-5">
              {warning && <p className="mb-3 rounded-xl border border-signal-400/40 bg-signal-500/10 p-3 text-sm text-signal-300">{warning}</p>}
              <label htmlFor="context-json" className="mb-2 block font-mono text-xs uppercase tracking-wider text-ash">Context JSON</label>
              <textarea
                id="context-json"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setSaved(false);
                }}
                spellCheck={false}
                className="min-h-[62vh] w-full resize-y rounded-xl border border-obsidian-500 bg-obsidian-950 p-4 font-mono text-xs leading-5 text-phosphor-200 outline-none focus:border-brass-300"
              />
              {errors.length > 0 && (
                <div className="mt-3 rounded-xl border border-signal-400/50 bg-signal-500/10 p-3" role="alert">
                  <p className="text-sm font-semibold text-signal-300">Not saved</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-signal-300">
                    {errors.slice(0, 12).map((e) => <li key={e}>{e}</li>)}
                  </ul>
                </div>
              )}
              {saved && <p className="mt-3 text-sm text-phosphor-300" role="status">Context Memory saved.</p>}
            </div>
            <footer className="flex flex-wrap justify-between gap-3 border-t border-obsidian-600 p-5">
              <button type="button" onClick={reset} className="rounded-xl border border-obsidian-500 px-4 py-2 text-sm text-ash hover:border-signal-400 hover:text-signal-300">Reset to seed</button>
              <button type="button" onClick={save} className="rounded-xl bg-brass-400 px-5 py-2 text-sm font-semibold text-obsidian-950 hover:bg-brass-300">Validate & save locally</button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
