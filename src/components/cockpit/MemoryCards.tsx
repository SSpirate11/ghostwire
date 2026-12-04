import type { Citation, ResolvedIntent } from "@/lib/agent/types";

const ICON: Record<Citation["kind"], string> = {
  user: "◎",
  contact: "◉",
  medication: "✚",
  event: "□",
  endpoint: "⌁",
  room: "⌂",
  place: "⌖",
  note: "≡",
  preference: "♡",
  shortcut: "·—",
};

export function EfficiencyBadge({ intent }: { intent: ResolvedIntent }) {
  return (
    <div className="rounded-xl border border-brass-400/35 bg-brass-800/20 px-4 py-3" data-testid="efficiency-badge">
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-brass-300">Tap efficiency</p>
      <p className="mt-1 text-sm font-semibold leading-5 text-brass-100">{intent.efficiency.summary}</p>
    </div>
  );
}

export function MemoryCards({ intent }: { intent: ResolvedIntent }) {
  return (
    <section aria-labelledby="memory-citations" className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="memory-citations" className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-brass-300">
          Grounded memory
        </h2>
        <span className="text-xs text-ash">{intent.citations.length} exact IDs</span>
      </div>
      <div className="space-y-2" data-testid="memory-citations">
        {intent.citations.map((c) => (
          <article key={c.id} className="rounded-xl border border-obsidian-600 bg-obsidian-950/60 p-3">
            <div className="flex items-start gap-3">
              <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brass-800/35 font-mono text-xs text-brass-200">
                {ICON[c.kind]}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <strong className="text-sm text-parchment">{c.label}</strong>
                  <code className="text-[10px] text-phosphor-300">{c.id}</code>
                </div>
                <p className="mt-1 break-words text-xs leading-5 text-ash">{c.snippet}</p>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
