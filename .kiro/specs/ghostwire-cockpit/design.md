# Design Document: GhostWire Accessibility Cockpit

## Overview

GhostWire is a Next.js App Router app. Almost all logic lives in framework-free TypeScript modules under `src/lib/`, which are unit-tested with Vitest and reused by the UI, the API routes and the MCP server. React only renders state and forwards switch edges.

Every press flows one way through a single pipeline:

```
switch edge → PulseNormalizer → (calibrator | decoder | safety gate) → controller state → UI
```

Two API routes are the only server code: `/api/resolve` drafts an intent, and `/api/dispatch` sends a confirmed one. Neither route can trigger the other.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    KB[Spacebar] --> N
    KEY[Brass key: pointer/touch] --> N
    MIC[Mic: AnalyserNode RMS] --> N
    BLINK[Blink: MediaPipe, lazy] --> N
    SIM[Tremor sim / presets] --> N
    N[PulseNormalizer<br/>35 ms debounce] --> C[GhostWireController<br/>state machine]
    C --> CAL[AdaptiveCalibrator]
    C --> DEC[MorseDecoder<br/>shorthand / full]
    C --> GATE[SafetyGate]
    C --> UI[Cockpit UI<br/>scope, key, gate, audit]
    CTX[(Context Memory<br/>seed + localStorage)] --> C
  end
  C -- submission + context + local clock --> R[/api/resolve/]
  R --> LR[Local resolver<br/>deterministic]
  R -. key set .-> LLM[OpenAI / Anthropic<br/>strict JSON]
  LLM --> GR[Grounding check]
  GATE -- dot confirmation --> D[/api/dispatch/]
  D --> NT[ntfy.sh POST]
  D --> WH[Webhook POST<br/>SSRF guard]
  GATE -- dot confirmation --> ICS[.ics download]
  subgraph Kiro
    MCP[mcp/ghostwire-server.ts] --> CTX
    MCP --> NT
  end
```

### State machine

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> CALIBRATING: first press, no profile
  IDLE --> TAPPING: first press, saved profile
  CALIBRATING --> TAPPING: 3 valid taps
  TAPPING --> CALIBRATING: recalibrate
  TAPPING --> RESOLVING: submission
  RESOLVING --> SAFETY_GATE: intent resolved
  RESOLVING --> TAPPING: no match / error
  SAFETY_GATE --> DISPATCHED: dot
  SAFETY_GATE --> ABORTED: dash or long hold
  DISPATCHED --> TAPPING: next press
  ABORTED --> TAPPING: next press
```

`SAFETY_GATE` has exactly two exits. Mode changes, recalibration and reset are blocked while the gate is open; the user has to abort first.

## Components and Interfaces

### `src/lib/switches/` (Req 1, 2, 3, 4)

| Module | Responsibility |
|---|---|
| `types.ts` | `SwitchSource`, `EdgeSink`, `NormalizedPulse` |
| `pulseNormalizer.ts` | One press at a time across sources; merges re-presses within 35 ms; flags presses < 35 ms as `bounced`. Pure, driven by `down/up/tick(now)`. |
| `keyboard.ts` | Spacebar driver; ignores repeat and editable targets; `preventDefault` on both edges; releases on window blur. |
| `micSwitch.ts` | `BreathDetector` (pure: 2 s noise floor at the 90th percentile, margin + 4 dB hysteresis) and `MicSwitch` (getUserMedia with NS/AGC/EC off, AnalyserNode `fftSize 512`, polled every 10 ms). |
| `blinkSwitch.ts` | Only loaded by dynamic `import()` once the toggle is on. `BlinkEdgeDetector` (pure: closure ≥ 200 ms → press back-dated to closure start) and `BlinkSwitch` (MediaPipe FaceLandmarker blendshapes `eyeBlinkLeft/Right`). |

The pointer driver is inside `TelegraphKey.tsx` (pointer events with pointer capture).

### `src/lib/morse/` (Req 5, 6, 7)

| Module | Responsibility |
|---|---|
| `codes.ts` | ITU table, encode/decode, prosigns `AR` (`.-.-.`) and ERROR (8 dots), live candidates. |
| `calibrator.ts` | `AdaptiveCalibrator`: 3-tap `· — ·` calibration, `threshold = √(dot·dash)`, derived gaps, EMA adaptation with an ambiguity band, `classify()`. `DEBOUNCE_MS = 35`. |
| `shorthand.ts` | `matchShorthand(letters, codes)` → `exact`, `exact-ambiguous`, `prefix` or `none`. |
| `decoder.ts` | `MorseDecoder`: presses + `tick(now)` → `symbol`, `letter`, `space`, `backspace`, `clear`, `invalid-letter`, `submit` events. Time is injected. |
| `tremorSim.ts` | Seeded generator of jittered press timings (optionally with calibration taps and bounces), used by the UI simulation, presets, MCP and tests. |

Derived timings (all from the learned profile, clamped to sane bounds):

- `letterGap = clamp(max(2.5·threshold, 2.5·intraGap), 300, 3000)`
- `wordGap = 2.2·letterGap`
- `longHold = clamp(max(2.5·dash, 4·threshold), 1000, 5000)`

### `src/lib/agent/` (Req 8, 9)

| Module | Responsibility |
|---|---|
| `context.ts` | Zod schema for Context Memory, ID reference checks, `DEFAULT_CONTEXT`, localStorage load. |
| `types.ts` | Zod schemas for `ResolvedIntent`, `DispatchPlan`, `ResolveRequest`, citations. These are shared by both API routes. |
| `time.ts` | Calendar math on plain `YYYY-MM-DD` / `HH:MM` strings, computed in UTC so the server's time zone never leaks in. |
| `citations.ts` | `citeById` and the typed citation builders. |
| `localResolver.ts` | `selectTarget` (shortcut code or Full Morse keywords) and one builder per action, producing the message, recipient, citations and dispatch plan. |
| `efficiency.ts` | Tap Efficiency Metric. |
| `grounding.ts` | Strict JSON schema for the LLM and `checkGrounding` (unknown IDs and recipients; phone numbers, URLs, times, doses or temperatures not in the corpus). |
| `llmResolver.ts` | Server only. Runs the local resolver first, then OpenAI (`json_schema` strict) or Anthropic (forced tool use), validates, checks grounding, and merges the LLM text into the grounded plan. Any failure falls back with a note. |

### `src/lib/dispatch/` (Req 10, 11)

| Module | Responsibility |
|---|---|
| `stateMachine.ts` | `CockpitState`, allowed-transition table, `transition()` that throws on an illegal move. |
| `safetyGate.ts` | `openGate(intent, now)` → `GateTicket {intentId, nonce, openedAt, armedAt = openedAt + 400}`; `decideGatePress(ticket, press, class)` → `confirm`, `abort` or `ignore`; `assertConfirmed(intent, confirmation, ticket?)` throws `SafetyGateError`. |
| `ntfy.ts` | `generateSessionTopic()`, `buildNtfyRequest(plan, baseUrl)` (ASCII-only `Title`, `Priority`, `Tags` headers), `sendNtfy()`. Shared with the MCP server. |
| `ics.ts` | RFC 5545 VCALENDAR builder: CRLF line endings, escaping, 75-octet folding, floating local time, `UID` and `SEQUENCE` for updates. |
| `urlGuard.ts` | `isPrivateAddress(ip)` and `assertPublicHttpsUrl(url, lookup)`: HTTPS only, no credentials, no IP-literal or DNS-resolved private, loopback, link-local or CGNAT addresses. |
| `client.ts` | `dispatchConfirmed()`: asserts the confirmation against the gate ticket, POSTs `/api/dispatch`, downloads the `.ics`, appends the med log, and returns per-channel results. |

### `src/lib/engine/controller.ts` (Req 1, 5, 6, 7, 10)

`GhostWireController` owns the normalizer, calibrator, decoder, state, gate ticket, intent, notices and audit feed. It exposes `subscribe/getSnapshot` for `useSyncExternalStore` and is also used directly by unit tests. It has these injected dependencies:

```ts
interface ControllerDeps {
  resolve(submission: Submission): Promise<ResolveResponse>;
  dispatch(intent: ResolvedIntent, confirmation: GateConfirmation, ticket: GateTicket): Promise<ChannelResult[]>;
  sounds?: { press(down: boolean): void; confirm(): void; abort(): void };
  loadProfile?(): TimingProfile | null;
  saveProfile?(p: TimingProfile | null): void;
}
```

How the controller handles a press in each state:

| State | Press handling |
|---|---|
| IDLE | Go to `CALIBRATING` (no profile) or `TAPPING`, then handle the press in that state. |
| CALIBRATING | `addCalibrationTap`. On `complete`, save the profile and go to `TAPPING`. |
| TAPPING | `decoder.pushPress`. On `submit`, go to `RESOLVING` and call `resolve`. Stale responses are dropped by a sequence number. |
| RESOLVING | Ignore. |
| SAFETY_GATE | `decideGatePress`. On confirm, go to `DISPATCHED` and dispatch asynchronously; the audit entry updates per channel. On abort, go to `ABORTED`. |
| DISPATCHED / ABORTED | Go to `TAPPING` and treat the press as the first of a new sequence. |

`replay(presses)` schedules simulated `down/up` edges through the same normalizer. It never touches the gate directly.

### API routes

`POST /api/resolve`
- **Body:** `ResolveRequest {input, context, clock, sessionTopic}`, at most 64 KB.
- **Validation:** Zod, then `checkReferences`.
- **Response:** `ResolveResponse`.
- **Engine:** `resolveWithLlm(req, meta, process.env)`. It is the deterministic local resolver when no keys are set.

`POST /api/dispatch`
- **Body:** `{intent: ResolvedIntent, confirmation: GateConfirmation}`, at most 64 KB.
- **Process:**
  1. Zod validation, then `assertConfirmed(intent, confirmation)`; failure returns 403.
  2. ntfy and webhook run concurrently with `Promise.allSettled`, each with a 6 s timeout.
  3. The webhook passes `assertPublicHttpsUrl` and is sent with `redirect: "manual"`.
- **Dry run:** with `GHOSTWIRE_DISPATCH_DRY_RUN=1`, each channel reports `dry-run` instead of sending.
- **Response:** `{ok, results: ChannelResult[]}`.

The server confirmation check guards against code paths that skip the gate, not against a hostile client, which could post to public ntfy.sh directly anyway.

### UI (`src/app`, `src/components`) (Req 12)

- **`app/layout.tsx`:** fonts via `next/font` (Fraunces for display, IBM Plex Sans and Mono for text), metadata, dark theme.
- **`app/page.tsx`:** a server component that renders the client `<Cockpit/>`.
- **`components/useCockpit.ts`:** creates the controller once, then:
  - attaches the keyboard switch;
  - runs the `requestAnimationFrame` tick loop;
  - owns Context Memory state, the session topic (sessionStorage), mute, audio, the mic and blink switches;
  - builds the `ResolveRequest`, falling back to `resolveLocally` in the browser if `/api/resolve` is unreachable.
- **Components:**
  - `TelegraphKey`, `Oscilloscope` (canvas, DPR-aware, 60 fps, reads controller scope data by ref, not by React state)
  - `ProgressGuide`, `DecoderReadout`, `StagePanel` (calibration, tapping cheat sheet, gate, result), `MemoryCards`, `EfficiencyBadge`
  - `AuditFeed`, `SwitchPanel` (mic meter plus a lazy blink panel), `ReceiverLink` (copy and open the ntfy topic), `DemoControls`, `ContextDrawer`
  - an `aria-live` region for announcements
- **Hydration safety:** anything that reads `window`, `localStorage`, `sessionStorage`, audio or the clock runs in effects. The first client render matches the server render.

### Audio (`src/lib/audio/telegraphAudio.ts`)

- **Context:** a lazily created `AudioContext`, resumed on the first gesture.
- **Sounds:**
  - Relay click: a short noise burst through a band-pass filter, with a different pitch for press and release.
  - Confirm chime: two sine partials.
  - Abort: a low square-wave tone.
- **Muting:** muted when the user mutes, and also whenever the mic switch is listening.

### Kiro integration

- **Steering:** `.kiro/steering/ghostwire-invariants.md` (always included).
- **Specs:** this directory.
- **Hooks (v1 format, `.kiro/hooks/*.json`):**
  - `verify-morse-safety.json`: on `PostFileSave` with matcher `src/lib/.*\.ts$`, runs the command `npx vitest run` (timeout 120 s).
  - `sync-shorthand-docs.json`: on `PostFileSave` with matcher `src/data/context\.json$`, injects an agent prompt to check the README shorthand cheat sheet against `context.json`.
- **MCP:** `mcp/ghostwire-server.ts` uses `McpServer` and `StdioServerTransport` from `@modelcontextprotocol/sdk` and runs with `tsx`. It reuses `src/lib` modules through relative imports. Its tools:
  - `get_context_graph`: reads `src/data/context.json` from disk, validates it, and returns a summary plus the relationships between records (shortcut → contact, event, medication or room).
  - `simulate_tremor_taps`: wraps `tremorSim`. Inputs are letters or Morse, seed, dot/dash ms, jitter and bounce probability. Output is the press list, the expected calibrated profile, and the decode of the sequence through the real calibrator and decoder.
  - `trigger_ntfy_test`: validates the topic and POSTs a test message to ntfy.sh using `buildNtfyRequest`.
- **MCP config:** `.kiro/settings/mcp.json` runs it with `npx -y tsx <absolute path>`, because Kiro does not document a working directory for MCP servers.

## Data Models

- **Context Memory** (`context.json`): `user`, `contacts[]`, `medications[]`, `events[]` (with a `dayOffset`), `endpoints.push` (`topic: ""` means the session topic), `endpoints.webhook`, `room`, `home`, `medicalNotes`, `preferences[]`, `shortcuts[]` (`code`, `action`, and references to other records).
- **ResolvedIntent:** `id`, `resolvedAt`, `actionType`, `title`, `message`, `recipient`, `citations[]`, `plan {ntfy, ics|null, webhook|null, medLog|null}`, `efficiency`, `resolver`, `resolverNote`, `input`.
- **GateTicket / GateConfirmation:** described under `safetyGate.ts`. The confirmation also records the confirming press times.
- **AuditEntry:** `id`, `at`, `intentId`, `title`, `actionType`, `status` (`dispatching`, `dispatched`, `partial`, `failed` or `aborted`), `channels[]`, `efficiency`.
- **localStorage keys:** `ghostwire.profile.v1`, `ghostwire.context.v1`, `ghostwire.audit.v1`, `ghostwire.medlog.v1`, `ghostwire.muted`.
- **sessionStorage key:** `ghostwire.topic`.

## Error Handling

- **Mic or camera denied:** the switch shows an error state; the other switches keep working.
- **`/api/resolve` unreachable:** the browser runs the local resolver and shows a notice.
- **LLM errors, timeouts, schema failures or grounding failures:** the local draft is used, with `resolverNote` explaining why.
- **Unknown shorthand:** the system returns to TAPPING and shows a notice listing the known codes.
- **Dispatch channel failure:** the failure is recorded per channel and the audit status becomes `partial` or `failed`. Nothing is retried automatically, because a retry would be a dispatch without a fresh confirmation.
- **Invalid Context Memory edits:** the drawer lists errors and does not save.

## Testing Strategy

- **Vitest** (`tests/unit`):
  - calibrator math and adaptation
  - debounce in both the normalizer and the calibrator
  - ITU encode/decode, full-mode backspace, clear and AR, and shorthand exact/prefix/max
  - state machine transitions
  - Safety Gate: arm delay, dot confirms, dash aborts, `assertConfirmed` and `dispatchConfirmed` reject without a confirmation
  - controller end-to-end with fake resolve and dispatch
  - local resolver grounding: every citation ID exists, and no message includes an unknown phone number
  - grounding check, `.ics` format, URL guard, tremor simulation determinism
- **Playwright** (`tests/e2e`): the production build with `GHOSTWIRE_DISPATCH_DRY_RUN=1`.
  - Timed `Space` presses calibrate (`· — ·`), enter `S R`, reach the Safety Gate, and press a dot.
  - The test then checks the audit feed shows the dispatched entry and that a `.ics` download happened.
- **MCP:** `npm run mcp:check` (tsc), plus a smoke script that calls the tools through the SDK `Client` over stdio.
