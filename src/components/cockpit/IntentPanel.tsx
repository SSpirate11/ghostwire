import type { ResolvedIntent } from "@/lib/agent/types";
import type { CockpitSnapshot } from "@/lib/engine/controller";

function stateTitle(state: CockpitSnapshot["state"]): string {
  switch (state) {
    case "IDLE":
      return "Ready on the wire";
    case "CALIBRATING":
      return "Learn your rhythm";
    case "TAPPING":
      return "Tap a shorthand";
    case "RESOLVING":
      return "Resolving from memory";
    case "SAFETY_GATE":
      return "Safety Gate";
    case "DISPATCHED":
      return "Dispatch complete";
    case "ABORTED":
      return "Dispatch aborted";
  }
}

function IntentDraft({ intent }: { intent: ResolvedIntent }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-brass-300">{intent.actionType.replaceAll("_", " ")}</span>
          <h3 className="mt-1 font-display text-xl text-parchment">{intent.title}</h3>
        </div>
        <span className="rounded-full border border-phosphor-400/30 bg-phosphor-500/10 px-2 py-1 text-xs text-phosphor-200">
          {intent.resolver === "local" ? "Deterministic resolver" : `${intent.resolver} + grounding`}
        </span>
      </div>
      {intent.recipient && (
        <p className="text-sm text-ash">
          Recipient: <strong className="text-parchment">{intent.recipient.name}</strong> <code className="text-xs">[{intent.recipient.contactId}]</code>
        </p>
      )}
      <blockquote className="rounded-xl border-l-2 border-brass-400 bg-obsidian-950/70 p-4 text-sm leading-6 text-parchment" data-testid="draft-message">
        {intent.message}
      </blockquote>
      {intent.resolverNote && <p className="rounded-lg bg-brass-800/25 px-3 py-2 text-xs text-brass-100">{intent.resolverNote}</p>}
    </div>
  );
}

export function IntentPanel({ snapshot }: { snapshot: CockpitSnapshot }) {
  const { state, profile, calibrationTaps, intent } = snapshot;
  const expected = ["SHORT ·", "LONG —", "SHORT ·"];

  return (
    <section
      aria-labelledby="stage-heading"
      className={[
        "panel relative overflow-hidden p-5",
        state === "SAFETY_GATE" ? "border-signal-400/60 shadow-[0_0_40px_-16px_rgb(242_83_63/0.45)]" : "",
      ].join(" ")}
      data-testid="stage-panel"
    >
      <div aria-hidden className="absolute left-3 top-3 rivet" />
      <div aria-hidden className="absolute right-3 top-3 rivet" />
      <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.24em] text-ash">Current operation · {state}</p>
      <h2 id="stage-heading" className="font-display text-2xl font-semibold text-brass-100">
        {stateTitle(state)}
      </h2>

      {(state === "IDLE" || state === "CALIBRATING") && !profile && (
        <div className="mt-5">
          <p className="text-sm leading-6 text-ash">Tap your natural short, long, short rhythm. GhostWire derives every timing boundary from you.</p>
          <div className="mt-4 grid grid-cols-3 gap-2" data-testid="calibration-progress">
            {expected.map((label, i) => (
              <div
                key={label}
                className={[
                  "rounded-xl border px-2 py-3 text-center font-mono text-sm",
                  i < calibrationTaps
                    ? "border-phosphor-400/50 bg-phosphor-500/10 text-phosphor-200"
                    : i === calibrationTaps
                      ? "border-brass-300 bg-brass-800/30 text-brass-100"
                      : "border-obsidian-600 text-ash",
                ].join(" ")}
              >
                {i < calibrationTaps ? "✓ " : `${i + 1}. `}
                {label}
              </div>
            ))}
          </div>
        </div>
      )}

      {state === "TAPPING" && (
        <div className="mt-4 space-y-3">
          <p className="text-sm leading-6 text-ash">Enter 2–4 Morse letters. GhostWire expands them only from your Context Memory.</p>
          {profile && (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded bg-phosphor-500/10 px-2 py-1 text-phosphor-200">Dot ≈ {profile.dotMs} ms</span>
              <span className="rounded bg-brass-800/30 px-2 py-1 text-brass-100">Dash ≈ {profile.dashMs} ms</span>
              <span className="rounded bg-obsidian-700 px-2 py-1 text-ash">Boundary {profile.thresholdMs} ms</span>
            </div>
          )}
        </div>
      )}

      {state === "RESOLVING" && (
        <div className="mt-5 flex items-center gap-3 text-sm text-ash">
          <span className="size-5 animate-spin rounded-full border-2 border-brass-700 border-t-brass-300" aria-hidden />
          Checking exact memory records and building a dispatch plan…
        </div>
      )}

      {intent && (state === "SAFETY_GATE" || state === "DISPATCHED" || state === "ABORTED") && (
        <div className="mt-5">
          <IntentDraft intent={intent} />
          {state === "SAFETY_GATE" && (
            <div className="mt-5 overflow-hidden rounded-xl border border-signal-400/60 bg-signal-500/10 p-4" data-testid="safety-gate">
              <div className="gate-arm-bar -mx-4 -mt-4 mb-4 h-1 bg-signal-400" aria-hidden />
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-signal-300">One-tap authorization required</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="gate-pulse rounded-lg border border-phosphor-400/40 bg-phosphor-500/10 p-3">
                  <strong className="font-mono text-lg text-phosphor-200">DOT ·</strong>
                  <span className="ml-2 text-sm text-parchment">Confirm & dispatch</span>
                </div>
                <div className="rounded-lg border border-signal-400/40 bg-signal-500/10 p-3">
                  <strong className="font-mono text-lg text-signal-300">DASH —</strong>
                  <span className="ml-2 text-sm text-parchment">Cancel everything</span>
                </div>
              </div>
              <p className="mt-3 text-xs text-ash">No timeout. No auto-confirm. Your next deliberate press decides.</p>
            </div>
          )}
          {state === "DISPATCHED" && <p className="mt-4 rounded-xl border border-phosphor-400/40 bg-phosphor-500/10 p-3 text-sm text-phosphor-200">Confirmed by dot. See each channel in the audit feed.</p>}
          {state === "ABORTED" && <p className="mt-4 rounded-xl border border-obsidian-500 bg-obsidian-800 p-3 text-sm text-ash">Cancelled by dash. No external request was made.</p>}
        </div>
      )}
    </section>
  );
}
