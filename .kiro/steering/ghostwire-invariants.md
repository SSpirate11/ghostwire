---
inclusion: always
---

# GhostWire Engineering Invariants

These rules are mandatory for all GhostWire work. Do not bypass or weaken them. If a requested change would conflict with one, stop and flag the conflict before writing code.

## 1. Single-Switch Accessibility First

- Every primary workflow must be 100% operable using ONLY a single switch input:
  - Spacebar (`keydown` / `keyup`)
  - An on-screen touch/click button
  - Microphone breath/hum input
- No primary workflow may require a mouse pointer, multi-key shortcut, text field, or fine-motor gesture.
- Also provide quick demo preset buttons so judges can trigger representative flows instantly. Presets are a supplement and never replace the single-switch path.

## 2. Mandatory 1-Tap Safety Gate

- The AI agent must NEVER directly trigger an external push alert, email, webhook, or calendar export automatically.
- Every resolved intent MUST enter the `SAFETY_GATE` state and wait for an explicit user decision:
  - Confirm: dot (`.`)
  - Abort: dash (`-`)
- No code path, timeout, retry, or fallback may skip `SAFETY_GATE` or auto-confirm on the user's behalf.

## 3. Adaptive Tremor Calibration

- Never hardcode rigid WPM-based dot/dash boundaries.
- Derive dot/dash thresholds dynamically from the user's calibration taps, and keep adapting them during use.
- Debounce input noise: ignore presses shorter than 35 ms.

## 4. Zero Hallucinated Memory

- All contact names, medications, schedules, and endpoints must be strictly grounded in `src/data/context.json`, plus the user's localStorage edits.
- Never invent, infer, or autocomplete a value that is not present in those sources. If a required value is missing, say so and ask instead of guessing.
- Every resolved intent must cite the exact memory IDs it used.

## 5. External Dispatch Reliability

- Always support zero-key live push alerts via ntfy.sh, using a randomized per-session topic URL.
- Always support `.ics` calendar file downloads.
- Always ship a deterministic local fallback resolver so the deployed demo works with zero paid API keys.
- Dispatch from any of these channels still passes through `SAFETY_GATE` (rule 2).

## 6. Stack & Testing

- Next.js App Router
- TypeScript in strict mode
- Tailwind CSS
- Web Audio API
- Vitest for signal-processing and state-machine unit tests
- Playwright for end-to-end verification
