"use client";

import { useEffect, useRef, useState } from "react";
import type { CockpitApi } from "./useCockpit";
import type { MicStatus } from "@/lib/switches/micSwitch";

function MicMeter({ getStatus }: { getStatus: () => MicStatus }) {
  const [status, setStatus] = useState(getStatus);
  useEffect(() => {
    const timer = setInterval(() => setStatus({ ...getStatus() }), 60);
    return () => clearInterval(timer);
  }, [getStatus]);

  const pct = (db: number) => Math.max(0, Math.min(100, ((db + 90) / 90) * 100));
  return (
    <div>
      <div className="relative h-3 overflow-hidden rounded-full bg-obsidian-950 ring-1 ring-obsidian-500" aria-label={`Microphone ${Math.round(status.db)} decibels full scale`} role="meter" aria-valuemin={-90} aria-valuemax={0} aria-valuenow={Math.max(-90, Math.round(status.db))}>
        <div className={`h-full transition-[width] duration-75 ${status.active ? "bg-brass-300" : "bg-phosphor-400"}`} style={{ width: `${pct(status.db)}%` }} />
        {status.thresholds && (
          <>
            <span className="absolute inset-y-0 w-px bg-ash" style={{ left: `${pct(status.thresholds.floorDb)}%` }} title="Noise floor" />
            <span className="absolute inset-y-0 w-0.5 bg-signal-400" style={{ left: `${pct(status.thresholds.onDb)}%` }} title="Trigger" />
          </>
        )}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-ash">
        <span>{Math.round(status.db)} dBFS</span>
        {status.thresholds && <span>floor {Math.round(status.thresholds.floorDb)} · trigger {Math.round(status.thresholds.onDb)}</span>}
      </div>
    </div>
  );
}

export function SwitchPanel({ mic, blink }: { mic: CockpitApi["mic"]; blink: CockpitApi["blink"] }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const micOn = mic.phase !== "stopped" && mic.phase !== "error";
  const blinkOn = blink.status.phase !== "stopped" && blink.status.phase !== "error";

  return (
    <section aria-labelledby="switch-heading" className="panel p-4">
      <h2 id="switch-heading" className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-brass-300">Switch inputs</h2>
      <p className="mt-1 text-xs text-ash">Spacebar and brass key are always ready. Optional sensors ask permission only when enabled.</p>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/55 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-parchment">Breath / Hum</h3>
              <p className="text-xs text-ash">
                {mic.phase === "calibrating" ? "Stay quiet: measuring ambient sound for 2 seconds…" : mic.phase === "listening" ? "Listening for a puff or hum" : mic.phase === "starting" ? "Requesting microphone…" : "Web Audio RMS switch"}
              </p>
            </div>
            <button
              type="button"
              aria-pressed={micOn}
              onClick={() => void mic.toggle(!micOn)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${micOn ? "border-phosphor-400 bg-phosphor-500/15 text-phosphor-200" : "border-obsidian-500 text-ash"}`}
            >
              {micOn ? "On" : "Enable"}
            </button>
          </div>
          <div className="mt-3"><MicMeter getStatus={mic.getStatus} /></div>
          <div className="mt-3 flex items-center gap-3">
            <label htmlFor="mic-margin" className="text-xs text-ash">Sensitivity</label>
            <input
              id="mic-margin"
              type="range"
              min={6}
              max={24}
              step={1}
              value={mic.margin}
              onChange={(e) => mic.setMargin(Number(e.target.value))}
              className="min-w-0 flex-1 accent-brass-400"
            />
            <span className="w-10 font-mono text-xs text-brass-200">+{mic.margin}dB</span>
            {micOn && <button type="button" onClick={mic.recalibrate} className="rounded border border-obsidian-500 px-2 py-1 text-xs text-ash hover:text-parchment">Recalibrate</button>}
          </div>
          {mic.error && <p role="alert" className="mt-2 text-xs text-signal-300">Microphone: {mic.error}. Keyboard and brass key still work.</p>}
        </div>

        <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/55 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-parchment">Webcam Blink <span className="ml-1 rounded bg-obsidian-700 px-1.5 py-0.5 text-[10px] font-normal text-ash">optional</span></h3>
              <p className="text-xs text-ash">
                {blink.status.phase === "loading" ? "Loading blink model…" : blink.status.phase === "running" ? `Eye closure ${Math.round(blink.status.score * 100)}%` : blink.status.phase === "no-face" ? "No face detected" : "Off by default · lazy loaded"}
              </p>
            </div>
            <button
              type="button"
              aria-pressed={blinkOn}
              onClick={() => void blink.toggle(!blinkOn, videoRef.current)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${blinkOn ? "border-phosphor-400 bg-phosphor-500/15 text-phosphor-200" : "border-obsidian-500 text-ash"}`}
            >
              {blinkOn ? "On" : "Enable"}
            </button>
          </div>
          <div className="mt-3 grid grid-cols-[96px_1fr] items-center gap-3">
            <video ref={videoRef} muted playsInline aria-label="Blink switch camera preview" className={`h-[72px] w-24 rounded-lg bg-obsidian-900 object-cover ${blinkOn ? "block" : "opacity-25"}`} />
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-obsidian-800">
                <div className="h-full bg-phosphor-400 transition-[width]" style={{ width: `${Math.round(blink.status.score * 100)}%` }} />
              </div>
              <p className="mt-2 text-[11px] leading-4 text-ash">Close both eyes for at least 200 ms. Natural quick blinks are ignored.</p>
            </div>
          </div>
          {blink.status.error && <p role="alert" className="mt-2 text-xs text-signal-300">Camera: {blink.status.error}. Other switches still work.</p>}
        </div>
      </div>
    </section>
  );
}
