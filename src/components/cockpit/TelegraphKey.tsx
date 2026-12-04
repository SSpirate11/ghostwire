"use client";

import type { GhostWireController } from "@/lib/engine/controller";

/**
 * The giant brass key. Pointer events cover mouse, touch, pen and adaptive switches
 * that emulate a click. Pointer capture keeps the press alive if the finger slides off.
 */
export function TelegraphKey({ controller, down, armed }: { controller: GhostWireController; down: boolean; armed: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        aria-label="Telegraph key. Short press for dot, long press for dash. Spacebar works too."
        aria-pressed={down}
        data-testid="telegraph-key"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          controller.edge("pointer", "down", performance.now());
        }}
        onPointerUp={() => controller.edge("pointer", "up", performance.now())}
        onPointerCancel={() => controller.edge("pointer", "up", performance.now())}
        onLostPointerCapture={() => controller.edge("pointer", "up", performance.now())}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          // Spacebar is handled globally; stop Enter from doing anything surprising.
          if (e.key === "Enter") e.preventDefault();
        }}
        className="group relative size-52 touch-none select-none rounded-full outline-none sm:size-60"
      >
        {/* base plate */}
        <span aria-hidden className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_40%,#2e2a33,#0c0b0e_70%)] shadow-[inset_0_2px_0_rgb(245_220_156/0.1),0_30px_50px_-20px_rgb(0_0_0/0.9)]" />
        {/* contact ring */}
        <span
          aria-hidden
          className={[
            "absolute inset-5 rounded-full border-2 transition-[box-shadow,border-color] duration-75",
            down ? "border-brass-200 shadow-[0_0_40px_10px_rgb(236_197_102/0.55),inset_0_0_30px_rgb(236_197_102/0.4)]" : armed ? "border-brass-500/70" : "border-brass-700/60",
          ].join(" ")}
        />
        {/* knob */}
        <span
          aria-hidden
          className={[
            "absolute inset-9 flex items-center justify-center rounded-full transition-transform duration-75",
            "bg-[radial-gradient(circle_at_35%_30%,#fbefcf_0%,#ecc566_25%,#c68b25_55%,#6c4913_100%)]",
            "shadow-[inset_0_-8px_16px_rgb(63_42_11/0.8),inset_0_6px_10px_rgb(251_239_207/0.6),0_10px_20px_rgb(0_0_0/0.6)]",
            down ? "translate-y-1.5 scale-[0.97] brightness-110" : "group-hover:brightness-105",
          ].join(" ")}
        >
          <span className="font-display text-2xl font-semibold tracking-[0.2em] text-brass-800">TAP</span>
        </span>
      </button>
      <p className="text-center text-sm text-ash">
        <kbd className="rounded border border-obsidian-500 bg-obsidian-800 px-1.5 py-0.5 font-mono text-xs text-parchment">Space</kbd>{" "}
        · click · touch · breath · blink
      </p>
    </div>
  );
}
