import type { EdgeSink } from "./types";

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["button", "checkbox", "radio", "range", "submit", "reset"].includes(type);
  }
  return false;
}

/**
 * Spacebar switch. Ignores auto-repeat and typing in form fields (the Context Memory
 * drawer). Prevents default on both edges so a focused button is never "clicked"
 * by the switch.
 */
export function attachKeyboardSwitch(target: Window, sink: EdgeSink, code = "Space"): () => void {
  const onDown = (e: KeyboardEvent) => {
    if (e.code !== code || isEditable(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (e.repeat) return;
    sink("down", performance.now());
  };
  const onUp = (e: KeyboardEvent) => {
    if (e.code !== code || isEditable(e.target)) return;
    e.preventDefault();
    sink("up", performance.now());
  };
  // If focus leaves the window mid-press, release so the press cannot stick.
  const onBlur = () => sink("up", performance.now());
  target.addEventListener("keydown", onDown);
  target.addEventListener("keyup", onUp);
  target.addEventListener("blur", onBlur);
  return () => {
    target.removeEventListener("keydown", onDown);
    target.removeEventListener("keyup", onUp);
    target.removeEventListener("blur", onBlur);
  };
}
