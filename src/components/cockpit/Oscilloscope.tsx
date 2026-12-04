"use client";

import { useEffect, useRef } from "react";
import { DEBOUNCE_MS } from "@/lib/morse/calibrator";
import type { GhostWireController, ScopeKind } from "@/lib/engine/controller";
import type { MicStatus } from "@/lib/switches/micSwitch";

const WINDOW_MS = 8000;
const MIC_HISTORY = 240;

const COLORS: Record<ScopeKind, string> = {
  ".": "#55e294",
  "-": "#ecc566",
  long: "#ff7a6b",
  bounce: "#8a8494",
  calibration: "#c6fbdc",
};

/**
 * Cathode-ray "charge" scope. While a switch is held the trace climbs at 1 ms per ms;
 * crossing the amber line makes it a dash, crossing the red line a long hold. The
 * threshold lines move live as the calibrator adapts.
 */
export function Oscilloscope({ controller, getMic }: { controller: GhostWireController; getMic: () => MicStatus }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let width = 0;
    let height = 0;
    const mic: number[] = [];
    // Canvas font strings cannot resolve CSS custom properties.
    const computed = getComputedStyle(document.documentElement);
    const mono = computed.getPropertyValue("--font-plex-mono").trim() || "monospace";
    const sans = computed.getPropertyValue("--font-plex-sans").trim() || "sans-serif";

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { pulses, heldSince, profile, now } = controller.scope();
      const padL = 8;
      const padR = 8;
      const top = 14;
      const base = height - 22;
      const maxMs = profile ? profile.longHoldMs * 1.15 : 1400;
      const x = (t: number) => padL + ((t - (now - WINDOW_MS)) / WINDOW_MS) * (width - padL - padR);
      const y = (ms: number) => base - (Math.min(ms, maxMs) / maxMs) * (base - top);

      ctx.clearRect(0, 0, width, height);

      // CRT grid
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(85,226,148,0.07)";
      for (let gx = 0; gx <= 16; gx++) {
        const px = padL + (gx / 16) * (width - padL - padR);
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.lineTo(px, base);
        ctx.stroke();
      }
      for (let gy = 0; gy <= 6; gy++) {
        const py = top + (gy / 6) * (base - top);
        ctx.beginPath();
        ctx.moveTo(padL, py);
        ctx.lineTo(width - padR, py);
        ctx.stroke();
      }

      // Mic level (top band) when the breath switch is on
      const m = getMic();
      if (m.phase === "listening" || m.phase === "calibrating") {
        mic.push(m.db);
        if (mic.length > MIC_HISTORY) mic.shift();
        const my = (db: number) => top + 4 + (1 - (Math.max(-90, Math.min(0, db)) + 90) / 90) * 46;
        ctx.strokeStyle = "rgba(146,242,187,0.55)";
        ctx.beginPath();
        mic.forEach((db, i) => {
          const px = width - padR - (mic.length - 1 - i) * ((width - padL - padR) / MIC_HISTORY);
          if (i === 0) ctx.moveTo(px, my(db));
          else ctx.lineTo(px, my(db));
        });
        ctx.stroke();
        if (m.thresholds) {
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = "rgba(146,242,187,0.6)";
          ctx.beginPath();
          ctx.moveTo(padL, my(m.thresholds.onDb));
          ctx.lineTo(width - padR, my(m.thresholds.onDb));
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (mic.length) {
        mic.length = 0;
      }

      // Threshold lines
      const line = (ms: number, color: string, label: string, dash: number[]) => {
        const py = y(ms);
        ctx.setLineDash(dash);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(padL, py);
        ctx.lineTo(width - padR, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.font = `11px ${mono}`;
        ctx.fillText(label, padL + 6, py - 5);
      };
      line(DEBOUNCE_MS, "rgba(185,178,166,0.45)", `${DEBOUNCE_MS} ms debounce`, [2, 4]);
      if (profile) {
        line(profile.thresholdMs, "#ecc566", `DOT | DASH  ${profile.thresholdMs} ms`, [8, 5]);
        line(profile.longHoldMs, "rgba(255,122,107,0.8)", `LONG HOLD ⌫  ${profile.longHoldMs} ms`, [4, 6]);
      }

      // Pulses as charge ramps
      const ramp = (start: number, end: number, kind: ScopeKind, live: boolean) => {
        if (end < now - WINDOW_MS) return;
        const duration = end - start;
        const color = COLORS[kind];
        ctx.strokeStyle = color;
        ctx.fillStyle = color + "22";
        ctx.lineWidth = kind === "bounce" ? 1.5 : 2.5;
        ctx.shadowColor = color;
        ctx.shadowBlur = kind === "bounce" ? 0 : 10;
        ctx.beginPath();
        ctx.moveTo(x(start), base);
        ctx.lineTo(x(end), y(duration));
        if (!live) ctx.lineTo(x(end), base);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(x(start), base);
        ctx.lineTo(x(end), y(duration));
        ctx.lineTo(x(end), base);
        ctx.closePath();
        ctx.fill();
        if (kind === "bounce") {
          ctx.fillStyle = color;
          ctx.font = `10px ${mono}`;
          ctx.fillText("×", x(start) - 3, base - 10);
        } else if (!live) {
          ctx.fillStyle = color;
          ctx.font = `11px ${mono}`;
          const glyph = kind === "." ? "·" : kind === "-" ? "—" : kind === "long" ? "⌫" : "◦";
          ctx.fillText(glyph, x(end) - 4, base + 15);
        }
      };
      for (const p of pulses) ramp(p.start, p.end, p.kind, false);
      if (heldSince !== null) {
        const held = now - heldSince;
        const kind: ScopeKind = !profile ? "calibration" : held >= profile.longHoldMs ? "long" : held >= profile.thresholdMs ? "-" : ".";
        ramp(heldSince, now, kind, true);
      }

      // Baseline
      ctx.strokeStyle = "rgba(85,226,148,0.5)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, base);
      ctx.lineTo(width - padR, base);
      ctx.stroke();

      if (!profile) {
        ctx.fillStyle = "rgba(239,230,210,0.75)";
        ctx.font = `13px ${sans}`;
        const msg = "Uncalibrated: tap short, LONG, short to learn your timing";
        ctx.fillText(msg, Math.max(padL, width / 2 - ctx.measureText(msg).width / 2), top + (base - top) / 2);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [controller, getMic]);

  return (
    <canvas
      ref={canvasRef}
      className="h-56 w-full rounded-xl bg-[radial-gradient(ellipse_at_center,#0f1a14_0%,#060507_80%)] ring-1 ring-phosphor-500/20"
      role="img"
      aria-label="Pulse oscilloscope: each press is drawn as a rising trace; the amber line is your personal dot/dash boundary."
    />
  );
}
