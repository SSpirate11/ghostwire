# Implementation Plan

- [x] 1. Project scaffold and tooling
  - Next.js App Router, strict TypeScript, Tailwind v4, ESLint, Vitest, Playwright configs; `.env.example`; `.gitignore`
  - _Requirements: 13.1, 13.4_

- [x] 2. Morse core
  - [x] 2.1 ITU code tables, encode/decode, prosigns, candidates (`codes.ts`)
    - _Requirements: 7.1, 7.5, 7.6_
  - [x] 2.2 Adaptive calibrator: 3-tap · — ·, geometric-mean threshold, derived gaps, EMA adaptation, 35 ms bounce floor (`calibrator.ts`)
    - _Requirements: 2.1, 5.1-5.7_
  - [x] 2.3 Shorthand matcher (`shorthand.ts`) and decoder with letter/word gaps, long-hold backspace, ERROR clear, AR submit (`decoder.ts`)
    - _Requirements: 6.4-6.9, 7.2-7.8_
  - [x] 2.4 Seeded tremor timing generator (`tremorSim.ts`)
    - _Requirements: 12.8, 12.9_

- [x] 3. Switch layer
  - [x] 3.1 Pulse normalizer with chatter merge and bounce flagging
    - _Requirements: 1.6, 1.8, 2.1, 2.2_
  - [x] 3.2 Keyboard Spacebar driver
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.7_
  - [x] 3.3 Mic breath/hum switch with 2 s noise floor and hysteresis
    - _Requirements: 3.1-3.9_
  - [x] 3.4 Lazy blink switch
    - _Requirements: 4.1-4.7_

- [x] 4. Context Memory and resolver
  - [x] 4.1 Seed `src/data/context.json`; Zod schema, reference checks, localStorage load
    - _Requirements: 8.1-8.3, 8.5, 8.7_
  - [x] 4.2 Local resolver for SR, MD, SOS, WT and Full Morse free text, with citations and efficiency metric
    - _Requirements: 6.3, 9.3, 9.5, 9.9-9.12_
  - [x] 4.3 LLM resolver (OpenAI strict schema / Anthropic tool use) with grounding check and fallback
    - _Requirements: 9.4, 9.6-9.8_
  - [x] 4.4 `/api/resolve` route with body limit and validation
    - _Requirements: 9.1, 9.2_

- [x] 5. Safety Gate and dispatch
  - [x] 5.1 State machine with transition table
    - _Requirements: 10.1, 10.8, 10.9_
  - [x] 5.2 Gate tickets, arm delay, dot/dash decisions, `assertConfirmed`
    - _Requirements: 10.2-10.7_
  - [x] 5.3 ntfy request builder and session topic; `.ics` builder; webhook URL guard
    - _Requirements: 11.1, 11.3-11.8_
  - [x] 5.4 `/api/dispatch` route with confirmation check, parallel channels, dry-run
    - _Requirements: 10.7, 11.4, 11.7, 11.8, 11.11, 11.12_
  - [x] 5.5 Client dispatcher: confirmation assert, `.ics` download, med log
    - _Requirements: 10.7, 11.6, 11.9_

- [x] 6. Controller
  - [x] 6.1 `GhostWireController` wiring normalizer, calibrator, decoder, gate, audit feed, replay
    - _Requirements: 1.8, 1.9, 5.8-5.10, 6.8, 10.*, 11.10, 12.10_

- [x] 7. UI
  - [x] 7.1 Theme, fonts, layout, `useCockpit` hook (hydration-safe)
    - _Requirements: 12.1, 12.11, 12.12_
  - [x] 7.2 Telegraph key, oscilloscope canvas, audio engine with mute
    - _Requirements: 1.2, 2.3, 12.2-12.5_
  - [x] 7.3 Progress guide, decoder readout, stage panel (calibration, cheat sheet, Safety Gate, result)
    - _Requirements: 6.9, 7.3, 10.2, 12.6_
  - [x] 7.4 Memory cards, efficiency badge, audit feed, receiver link
    - _Requirements: 9.9, 11.2, 11.10, 12.7_
  - [x] 7.5 Switch panel (mic meter, lazy blink), mode toggle, demo presets, Simulate Tremor Input
    - _Requirements: 3.5, 3.6, 4.3, 12.8-12.10_
  - [x] 7.6 Context Memory drawer
    - _Requirements: 8.4-8.6_

- [x] 8. Tests
  - [x] 8.1 Vitest unit tests
    - _Requirements: 13.2_
  - [x] 8.2 Playwright E2E: Space keydown/keyup → Safety Gate → dispatched audit entry
    - _Requirements: 13.3_

- [x] 9. Kiro integration
  - [x] 9.1 Hooks: `verify-morse-safety.json`, `sync-shorthand-docs.json`
  - [x] 9.2 MCP server `mcp/ghostwire-server.ts` with `get_context_graph`, `simulate_tremor_taps`, `trigger_ntfy_test`; `.kiro/settings/mcp.json`; compile, stdio smoke-test, and Kiro tool call
  - _Requirements: 13.2_

- [x] 10. Pre-submission audit
  - [x] 10.1 `npx vitest run`, `npx playwright test`, `npm run build`, lint, typecheck all green
  - [x] 10.2 Zero-env-var check: local resolver active, random session topic, copy/open receiver link
  - [x] 10.3 README: problem, architecture diagram, Kiro usage (specs, steering, hooks, MCP), setup, judge quick start
  - _Requirements: 11.2, 13.4_
