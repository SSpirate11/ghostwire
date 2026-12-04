import type { ContextMemory } from "@/lib/agent/context";
import type { CockpitSnapshot } from "@/lib/engine/controller";

export function DemoControls({
  context,
  snapshot,
  onPreset,
  onTremor,
}: {
  context: ContextMemory;
  snapshot: CockpitSnapshot;
  onPreset(code: string): void;
  onTremor(): void;
}) {
  const blocked = snapshot.state === "SAFETY_GATE" || snapshot.state === "RESOLVING" || snapshot.replaying;
  return (
    <section aria-labelledby="demo-heading" className="panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="demo-heading" className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-brass-300">
            Judge quick demos
          </h2>
          <p className="mt-1 text-xs text-ash">Every button replays physical timings through the real switch engine. None confirms the Safety Gate.</p>
        </div>
        <button
          type="button"
          onClick={onTremor}
          disabled={blocked}
          className="rounded-xl border border-signal-400/50 bg-signal-500/10 px-4 py-2 text-sm font-semibold text-signal-300 hover:bg-signal-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          data-testid="simulate-tremor"
        >
          Simulate Tremor Input
        </button>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {context.shortcuts.map((shortcut) => (
          <button
            key={shortcut.id}
            type="button"
            disabled={blocked}
            onClick={() => onPreset(shortcut.code)}
            className="rounded-xl border border-brass-600/50 bg-brass-800/20 p-3 text-left transition-colors hover:border-brass-300 hover:bg-brass-800/40 disabled:cursor-not-allowed disabled:opacity-40"
            data-testid={`preset-${shortcut.code.toLowerCase()}`}
          >
            <span className="font-mono text-lg font-semibold tracking-[0.2em] text-brass-100">{shortcut.code.split("").join(" ")}</span>
            <span className="mt-1 block text-xs leading-4 text-ash">{shortcut.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
