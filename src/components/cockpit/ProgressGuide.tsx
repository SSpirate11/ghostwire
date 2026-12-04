import type { CockpitState } from "@/lib/dispatch/stateMachine";

const STEPS = ["Calibrate", "Tap Shorthand", "Safety Gate"] as const;

function stepStatus(state: CockpitState, calibrated: boolean): ("done" | "active" | "todo")[] {
  switch (state) {
    case "IDLE":
      return calibrated ? ["done", "active", "todo"] : ["active", "todo", "todo"];
    case "CALIBRATING":
      return ["active", "todo", "todo"];
    case "TAPPING":
    case "RESOLVING":
      return ["done", "active", "todo"];
    case "SAFETY_GATE":
      return ["done", "done", "active"];
    case "DISPATCHED":
    case "ABORTED":
      return ["done", "done", "done"];
  }
}

export function ProgressGuide({ state, calibrated }: { state: CockpitState; calibrated: boolean }) {
  const status = stepStatus(state, calibrated);
  return (
    <nav aria-label="Progress" className="panel px-4 py-3">
      <ol className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-0">
        {STEPS.map((label, i) => {
          const s = status[i]!;
          return (
            <li key={label} className="flex flex-1 items-center gap-3" aria-current={s === "active" ? "step" : undefined}>
              <span
                className={[
                  "flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-sm font-semibold",
                  s === "active" && "border-brass-300 bg-brass-400 text-obsidian-950 shadow-[0_0_18px_rgb(236_197_102/0.45)]",
                  s === "done" && "border-phosphor-400/60 bg-phosphor-500/15 text-phosphor-300",
                  s === "todo" && "border-obsidian-500 text-ash",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {s === "done" ? "✓" : i + 1}
              </span>
              <span className={s === "active" ? "font-semibold text-brass-200" : s === "done" ? "text-phosphor-200" : "text-ash"}>
                {i + 1}. {label}
              </span>
              {i < STEPS.length - 1 && <span aria-hidden className="mx-3 hidden h-px flex-1 bg-gradient-to-r from-brass-600/50 to-transparent sm:block" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
