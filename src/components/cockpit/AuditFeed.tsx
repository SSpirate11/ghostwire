import type { AuditEntry } from "@/lib/engine/controller";

const STATUS_STYLE: Record<AuditEntry["status"], string> = {
  dispatching: "border-brass-400/40 text-brass-200",
  dispatched: "border-phosphor-400/40 text-phosphor-200",
  partial: "border-brass-400/40 text-brass-200",
  failed: "border-signal-400/50 text-signal-300",
  aborted: "border-obsidian-500 text-ash",
};

export function AuditFeed({ entries, onClear }: { entries: AuditEntry[]; onClear(): void }) {
  return (
    <section aria-labelledby="audit-heading" className="panel p-4" data-testid="audit-feed">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-ash">Immutable in this session</p>
          <h2 id="audit-heading" className="font-display text-xl text-brass-100">
            Dispatched Audit Feed
          </h2>
        </div>
        {entries.length > 0 && (
          <button type="button" onClick={onClear} className="rounded-lg border border-obsidian-500 px-2.5 py-1.5 text-xs text-ash hover:border-brass-500 hover:text-parchment">
            Clear local feed
          </button>
        )}
      </div>
      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-obsidian-600 px-4 py-7 text-center text-sm text-ash">
          Confirmed and aborted intents appear here, with every channel result.
        </div>
      ) : (
        <ol className="space-y-3">
          {entries.map((entry) => (
            <li key={entry.id} className="rounded-xl border border-obsidian-600 bg-obsidian-950/65 p-3" data-testid="audit-entry">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-ash">{new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                  <h3 className="text-sm font-semibold text-parchment">{entry.title}</h3>
                </div>
                <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${STATUS_STYLE[entry.status]}`} data-testid="audit-status">
                  {entry.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-brass-200">{entry.efficiency.summary}</p>
              {entry.channels.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {entry.channels.map((c, i) => (
                    <li key={`${c.channel}-${i}`} className="flex items-start gap-2 text-xs">
                      <span aria-hidden className={c.status === "failed" ? "text-signal-300" : c.status === "skipped" ? "text-ash" : "text-phosphor-300"}>
                        {c.status === "failed" ? "×" : c.status === "skipped" ? "–" : "✓"}
                      </span>
                      <span className="font-mono uppercase text-ash">{c.channel}</span>
                      <span className={c.status === "failed" ? "font-mono text-signal-300" : "font-mono text-phosphor-300"}>{c.status}</span>
                      <span className="text-parchment">{c.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
