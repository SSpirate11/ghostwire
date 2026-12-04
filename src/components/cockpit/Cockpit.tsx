"use client";

import { AuditFeed } from "./AuditFeed";
import { ContextDrawer } from "./ContextDrawer";
import { DecoderReadout } from "./DecoderReadout";
import { DemoControls } from "./DemoControls";
import { IntentPanel } from "./IntentPanel";
import { EfficiencyBadge, MemoryCards } from "./MemoryCards";
import { Oscilloscope } from "./Oscilloscope";
import { ProgressGuide } from "./ProgressGuide";
import { ReceiverLink } from "./ReceiverLink";
import { SwitchPanel } from "./SwitchPanel";
import { TelegraphKey } from "./TelegraphKey";
import { useCockpit } from "./useCockpit";

export function Cockpit() {
  const app = useCockpit();
  const { snapshot } = app;
  const locked = snapshot.state === "SAFETY_GATE" || snapshot.state === "RESOLVING";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[1540px] px-4 pb-16 pt-5 sm:px-6 lg:px-8">
      <header className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-4">
          <div aria-hidden className="relative flex size-14 shrink-0 items-center justify-center rounded-full border border-brass-500/60 bg-obsidian-800 shadow-[inset_0_0_20px_rgb(198_139_37/0.2),0_0_25px_rgb(198_139_37/0.12)]">
            <span className="font-mono text-xl font-semibold text-brass-300">·—</span>
            <span className="absolute -inset-1 rounded-full border border-brass-700/40" />
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.32em] text-brass-400">Resurrected from 1844</p>
            <h1 className="font-display text-4xl font-semibold leading-none sm:text-5xl">
              <span className="brass-text">GhostWire</span>
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-ash">A one-button AI accessibility cockpit. Your rhythm, your memory, your final say.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="resolver-status" className="rounded-full border border-obsidian-500 bg-obsidian-800 px-3 py-1.5 text-xs text-ash">
            Resolver: <strong className="text-parchment">{app.resolverInfo?.resolver ?? "checking…"}</strong>
            {app.resolverInfo?.dryRun && <em className="ml-1 not-italic text-brass-300">dry-run</em>}
          </span>
          <button
            type="button"
            aria-pressed={app.muted}
            onClick={() => app.setMuted(!app.muted)}
            className="rounded-xl border border-obsidian-500 bg-obsidian-800 px-3 py-2 text-sm text-ash hover:border-brass-500 hover:text-parchment"
          >
            {app.muted ? "Sound off" : "Sound on"}
          </button>
          <ContextDrawer
            context={app.context}
            source={app.contextSource}
            warning={app.contextWarning}
            onSave={app.saveContext}
            onReset={app.resetContext}
          />
        </div>
      </header>

      <div className="mb-4">
        <ProgressGuide state={snapshot.state} calibrated={Boolean(snapshot.profile)} />
      </div>

      <div className="mb-4">
        <ReceiverLink topic={app.effectiveTopic} custom={Boolean(app.context.endpoints.push.topic)} />
      </div>

      <div aria-live="polite" aria-atomic="true" className="mb-4 min-h-10">
        <span className="sr-only">
          State {snapshot.state}. {snapshot.intent ? `Draft: ${snapshot.intent.message}` : ""}
        </span>
        {snapshot.notice && (
          <p
            key={snapshot.notice.id}
            className={[
              "rounded-xl border px-4 py-2 text-sm",
              snapshot.notice.tone === "success" && "border-phosphor-400/40 bg-phosphor-500/10 text-phosphor-200",
              snapshot.notice.tone === "warn" && "border-brass-400/40 bg-brass-800/20 text-brass-100",
              snapshot.notice.tone === "error" && "border-signal-400/50 bg-signal-500/10 text-signal-300",
              snapshot.notice.tone === "info" && "border-obsidian-500 bg-obsidian-800 text-parchment",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {snapshot.notice.text}
          </p>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(430px,0.92fr)]">
        <div className="space-y-4">
          <section className="panel relative p-4 sm:p-5" aria-labelledby="wire-heading">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-ash">Unified input line</p>
                <h2 id="wire-heading" className="font-display text-xl text-brass-100">Brass key & cathode scope</h2>
              </div>
              <button
                type="button"
                disabled={locked}
                onClick={app.recalibrate}
                className="rounded-lg border border-brass-600/60 px-3 py-1.5 text-xs text-brass-100 hover:border-brass-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Recalibrate · — ·
              </button>
            </div>
            <div className="grid items-center gap-5 md:grid-cols-[260px_minmax(0,1fr)]">
              <TelegraphKey controller={app.controller} down={snapshot.keyDown} armed={!locked} />
              <Oscilloscope controller={app.controller} getMic={app.mic.getStatus} />
            </div>
          </section>

          <DecoderReadout decoder={snapshot.decoder} />

          <div className="panel flex flex-wrap items-center justify-between gap-3 p-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-ash">Decoder mode</p>
              <p className="text-xs text-ash">Shorthand saves taps. Full Morse spells anything.</p>
            </div>
            <div className="inline-flex rounded-xl border border-obsidian-500 bg-obsidian-950 p-1" role="group" aria-label="Morse mode">
              {(["shorthand", "full"] as const).map((mode) => (
                <button
                  type="button"
                  key={mode}
                  disabled={locked}
                  aria-pressed={snapshot.decoder.mode === mode}
                  onClick={() => app.setMode(mode)}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold capitalize ${snapshot.decoder.mode === mode ? "bg-brass-400 text-obsidian-950" : "text-ash hover:text-parchment"} disabled:opacity-40`}
                >
                  {mode === "shorthand" ? "Shorthand (default)" : "Full Morse"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <IntentPanel snapshot={snapshot} />
          {snapshot.intent && <EfficiencyBadge intent={snapshot.intent} />}
          {snapshot.intent && <MemoryCards intent={snapshot.intent} />}
        </div>
      </div>

      <div className="mt-4 space-y-4">
        <DemoControls context={app.context} snapshot={snapshot} onPreset={app.playPreset} onTremor={app.simulateTremor} />
        <SwitchPanel mic={app.mic} blink={app.blink} />
        <AuditFeed entries={snapshot.audit} onClear={() => app.controller.clearAudit()} />
      </div>

      <footer className="mt-8 flex flex-col gap-2 border-t border-obsidian-700 pt-5 text-xs text-ash sm:flex-row sm:items-center sm:justify-between">
        <p>GhostWire never sends a push, webhook or calendar update without a dot at the Safety Gate.</p>
        <p className="font-mono">Next.js · Web Audio · ntfy.sh · local-first</p>
      </footer>
    </main>
  );
}
