import type { DecoderSnapshot } from "@/lib/morse/decoder";

function prettyMorse(code: string): string {
  return code.replaceAll(".", "●").replaceAll("-", "━");
}

export function DecoderReadout({ decoder }: { decoder: DecoderSnapshot }) {
  const match = decoder.shorthandMatch;
  const possible = match?.status === "prefix" ? match.candidates : match?.status === "exact-ambiguous" ? match.longer : [];

  return (
    <section aria-labelledby="decoder-heading" className="panel relative overflow-hidden p-4">
      <div aria-hidden className="absolute right-3 top-3 rivet" />
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 id="decoder-heading" className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-brass-300">
          Morse decoder
        </h2>
        <span className="rounded-full border border-obsidian-500 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ash">
          {decoder.mode}
        </span>
      </div>

      <div className="grid min-h-24 grid-cols-[1fr_auto] items-center gap-4 rounded-xl border border-phosphor-400/15 bg-obsidian-950/70 px-4 py-3 shadow-[inset_0_0_24px_rgb(39_196_114/0.04)]">
        <div className="min-w-0">
          <p className="mb-1 text-xs text-ash">Decoded</p>
          <p className="min-h-9 break-words font-mono text-2xl font-semibold tracking-[0.18em] text-phosphor-200" data-testid="decoded-text">
            {decoder.text || <span className="font-sans text-base font-normal tracking-normal text-obsidian-500">Waiting for signal…</span>}
          </p>
          <p className="mt-2 min-h-6 break-all font-mono text-base tracking-[0.22em] text-brass-300" data-testid="pending-morse">
            {prettyMorse(decoder.pending) || " "}
          </p>
        </div>
        <div className="flex size-20 shrink-0 flex-col items-center justify-center rounded-xl border border-phosphor-400/25 bg-phosphor-500/5">
          <span className="text-[10px] uppercase tracking-wider text-ash">Preview</span>
          <strong className="font-display text-4xl text-phosphor-300">{decoder.preview ?? "·"}</strong>
        </div>
      </div>

      <div className="mt-3 flex min-h-6 flex-wrap items-center gap-2 text-xs text-ash">
        {decoder.pending && decoder.candidates.length > 0 && (
          <>
            <span>Could be</span>
            {decoder.candidates.map((c) => (
              <span key={c} className="rounded border border-obsidian-500 bg-obsidian-800 px-1.5 py-0.5 font-mono text-parchment">
                {c}
              </span>
            ))}
          </>
        )}
        {possible.length > 0 && (
          <>
            <span>Possible shortcuts</span>
            {possible.map((c) => (
              <span key={c} className="rounded border border-brass-600/60 bg-brass-800/25 px-1.5 py-0.5 font-mono text-brass-200">
                {c.split("").join(" ")}
              </span>
            ))}
          </>
        )}
        {!decoder.pending && possible.length === 0 && (
          <span>{decoder.mode === "full" ? "Long hold = backspace · 8 dots = clear · AR .-.-. = submit" : "A letter commits after your personal pause."}</span>
        )}
      </div>
    </section>
  );
}
