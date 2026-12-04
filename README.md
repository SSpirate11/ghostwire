# GhostWire

[**Live application**](https://ghostwire-eight.vercel.app) · [**Public source**](https://github.com/SSpirate11/ghostwire) · [**MIT License**](LICENSE)

**The 1844 single-wire Morse telegraph, resurrected as a one-button AI accessibility cockpit.**

GhostWire lets a person with severe motor disability, tremor, or limited use of their hands turn a single binary switch into complete, grounded actions. A Spacebar, giant on-screen brass key, breath/hum, or deliberate blink feeds one timing engine. Two to four Morse letters can draft a caregiver alert, medication check-in, reschedule message with a calendar update, or room-comfort request.

Nothing leaves the app until the user explicitly taps a **dot to confirm** at the Safety Gate. A dash cancels it.

## The problem

Most communication and smart-home interfaces assume accurate pointing, several fingers, speech, or sustained typing. Those assumptions exclude people with ALS, cerebral palsy, spinal-cord injury, advanced tremor, and people working in hands-limited environments.

Classic Morse solved a similar bandwidth problem with one wire and two press lengths. GhostWire keeps that physical simplicity while using personal Context Memory to expand a few deliberate taps into a useful action. The user remains the final authority.

## What it does

- **One input pipeline:** Spacebar, pointer/touch key, Web Audio breath/hum, and optional lazy-loaded webcam blink input all become the same timed press.
- **Adaptive timing:** three taps (`short · long — short ·`) learn a personal dot/dash boundary. Presses under 35 ms are rejected as tremor or contact bounce.
- **Two decoder modes:** personal 2–4-letter shorthand by default, plus full ITU A–Z/0–9 Morse with live preview, long-hold backspace, eight-dot clear, and `AR` (`.-.-.`) submit.
- **Grounded resolution:** every contact, medication, event, endpoint, room setting, and citation comes from `src/data/context.json` plus validated local browser edits.
- **No-key fallback:** the deterministic resolver works with no OpenAI or Anthropic key.
- **Strict Safety Gate:** every resolved intent waits for a new dot (confirm) or dash (abort). The UI, client dispatcher, and API route all enforce confirmation.
- **Real outputs:** ntfy.sh push, RFC 5545 `.ics` download, optional HTTPS webhook, local dose log, and per-channel audit feed.
- **Judge controls:** quick presets and a seeded tremor simulation use the real timing engine and always stop at the Safety Gate.

## Shorthand cheat sheet

These examples mirror the `shortcuts` records in [`src/data/context.json`](src/data/context.json). The `sync-shorthand-docs` Kiro hook reminds the agent to update this table whenever that file changes.

| Tap letters | Morse | Context Memory ID | Grounded action |
|---|---|---|---|
| **S R** | `... .-.` | `shortcut-sr` | Draft a warm reschedule message to Sarah, cite the dentist conflict, find the next conflict-free day at the same time, and prepare an updated `.ics`. |
| **M D** | `-- -..` | `shortcut-md` | Log the 08:00 Riluzole and Baclofen doses and draft a caregiver check-in to Maria. |
| **S O S** | `... --- ...` | `shortcut-sos` | Prepare a priority-5 urgent alert to the primary emergency contact, grounded in the home address and medical notes. |
| **W T** | `.-- -` | `shortcut-wt` | Request the saved bedroom comfort setting (22.5 °C, fan low) through the optional webhook, with ntfy fallback. |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    K[Space / Brass Key] --> N[Pulse normalizer]
    M[Mic RMS] --> N
    B[Blink, lazy] --> N
    N --> C[Adaptive calibrator]
    C --> D[Morse decoder]
    D --> E[Controller state machine]
    X[(Context Memory<br/>seed + localStorage)] --> E
    E --> G[Safety Gate<br/>dot confirm / dash abort]
  end
  E --> R[/api/resolve/]
  R --> L[Deterministic local resolver]
  R -. optional key .-> AI[OpenAI / Anthropic<br/>strict JSON + grounding check]
  G --> P[/api/dispatch/]
  P --> NTFY[ntfy.sh]
  P --> WH[Public HTTPS webhook]
  G --> ICS[.ics download]
  MCP[GhostWire MCP server] --> X
  MCP --> NTFY
```

The core modules are framework-free TypeScript:

```text
src/lib/switches/   browser switch drivers + one pulse normalizer
src/lib/morse/      adaptive calibration, ITU decoder, shorthand, tremor simulator
src/lib/agent/      Context Memory schema, local/LLM resolvers, grounding, citations
src/lib/dispatch/   Safety Gate, state machine, ntfy, .ics, webhook SSRF guard
src/lib/engine/     the controller that owns the complete state transition pipeline
src/components/     the brass/cathode cockpit UI
src/app/api/        resolve, dispatch, and health routes
```

State progression:

```text
IDLE → CALIBRATING → TAPPING → RESOLVING → SAFETY_GATE → DISPATCHED | ABORTED
```

`SAFETY_GATE` has only two exits. It never times out or auto-confirms. Dispatch failures are reported per channel and are not retried automatically because a retry would need a fresh confirmation.

## Judge quick start

Requirements: Node.js 20.9 or later and a Chromium-based browser.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. No `.env` file is required.

1. At the top, copy the random `ghostwire-<8 chars>` session topic. Click **Open Live Receiver (ntfy.sh/app)** and subscribe to that topic.
2. Click **Simulate Tremor Input**. Watch sub-35 ms bounces get rejected, the personal threshold appear, and `S R` decode. The simulation stops at the Safety Gate.
3. Review the message, exact Context Memory IDs, dispatch outputs, and Tap Efficiency badge.
4. Make one short press on Spacebar or the brass key. That dot explicitly confirms. The ntfy receiver gets a live push and the browser downloads the calendar update.
5. Try a preset. At the Safety Gate, use a long press (dash) instead. The audit feed records an abort and sends nothing.
6. Enable **Breath / Hum** to see the two-second ambient calibration and live dB threshold, or enable the optional blink switch to lazy-load eye detection.

> ntfy topics are public to anyone who knows the topic string. GhostWire generates a random topic per browser session. Do not put sensitive real-world medical data into the public demo topic.

## Local setup and commands

```bash
npm install                 # install dependencies
npm run dev                 # development server
npm run typecheck           # strict TypeScript
npm run lint                # Next.js/React ESLint rules
npm test                    # Vitest unit suite
npm run test:e2e            # production-build Playwright flow
npm run build               # optimized Next.js build
npm run mcp:check           # compile and smoke-test all three MCP tools over stdio
```

Playwright installs Chromium separately if it is not already present:

```bash
npx playwright install chromium
```

### Optional environment variables

Copy `.env.example` to `.env.local` only if needed.

| Variable | Purpose |
|---|---|
| `OPENAI_API_KEY` | Optional strict-JSON draft refinement. OpenAI wins if both providers are set. |
| `OPENAI_MODEL` | Defaults to `gpt-4o-mini`. |
| `ANTHROPIC_API_KEY` | Optional forced-tool draft refinement. |
| `ANTHROPIC_MODEL` | Defaults to `claude-haiku-4-5`. |
| `NTFY_BASE_URL` | Optional self-hosted ntfy origin; defaults to `https://ntfy.sh`. |
| `GHOSTWIRE_DISPATCH_DRY_RUN=1` | Validate dispatch without network traffic. Playwright sets this automatically. |

If a provider fails, times out, returns invalid JSON, cites an unknown ID, or introduces an ungrounded phone number, URL, time, dose, or temperature, GhostWire discards the provider draft and uses the local result.

## Context Memory

The seed in [`src/data/context.json`](src/data/context.json) uses relative `dayOffset` values so the demo does not expire. Open **Context Memory** in the app to edit its JSON. Saving validates field formats, unique IDs, and every cross-record reference before writing to `localStorage`. **Reset to seed** removes local edits.

The public demo uses fictional people, phone numbers, addresses, and medical details.

## How Kiro was used

### Specs

Spec-driven development lives at [`.kiro/specs/ghostwire-cockpit/`](.kiro/specs/ghostwire-cockpit/):

- [`requirements.md`](.kiro/specs/ghostwire-cockpit/requirements.md): user stories and testable acceptance criteria.
- [`design.md`](.kiro/specs/ghostwire-cockpit/design.md): architecture, data models, API boundaries, state machine, error handling, and test plan.
- [`tasks.md`](.kiro/specs/ghostwire-cockpit/tasks.md): implementation checklist traced back to requirements.

### Always-on steering

[`.kiro/steering/ghostwire-invariants.md`](.kiro/steering/ghostwire-invariants.md) has `inclusion: always`. It protects single-switch accessibility, the mandatory Safety Gate, adaptive calibration, grounded memory, key-free outputs, and the required stack.

### Agent hooks

Kiro loads the v1 hooks from [`.kiro/hooks/`](.kiro/hooks/):

- `verify-morse-safety.json`: after an agent saves `src/lib/**/*.ts`, runs `npx vitest run`.
- `sync-shorthand-docs.json`: after an agent saves `src/data/context.json`, injects a prompt to compare this README cheat sheet with the shortcut records.

Hooks run on changes made by the Kiro agent. They do not fire for arbitrary editor saves.

### GhostWire MCP server

[`mcp/ghostwire-server.ts`](mcp/ghostwire-server.ts) uses `@modelcontextprotocol/sdk` with stdio and exposes:

| Tool | Behavior |
|---|---|
| `get_context_graph` | Reads and validates `src/data/context.json`, then returns record counts, shortcut summaries, and ID-reference edges. |
| `simulate_tremor_taps` | Produces deterministic jittered millisecond timings, including optional calibration, uneven presses, bounce noise, and release chatter. |
| `trigger_ntfy_test` | Sends one real notification to an explicitly supplied ntfy.sh topic. It has an external side effect and is not auto-approved. |

Workspace MCP configuration belongs in `.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "ghostwire": {
      "command": "npx",
      "args": ["--no-install", "tsx", "mcp/ghostwire-server.ts"],
      "disabled": false,
      "autoApprove": ["get_context_graph", "simulate_tremor_taps"],
      "disabledTools": []
    }
  }
}
```

The two read-only/testing tools are auto-approved. `trigger_ntfy_test` deliberately requires approval because it sends externally. The command resolves the workspace-local `tsx` dependency, so the configuration remains portable when the repository moves. Validate the server and make a real protocol call to `get_context_graph` with:

```bash
npm run mcp:check
```

## Safety and privacy notes

- A resolved intent cannot call dispatch. It must first become visible in `SAFETY_GATE`.
- A confirming press must start after the 400 ms gate-arm window, preventing the last Morse tap from carrying into confirmation.
- The client checks the gate ticket and intent nonce before any fetch, file download, or dose log. `/api/dispatch` separately rejects a missing, malformed, dash, or different-intent confirmation.
- Webhooks require public HTTPS on port 443. DNS results are checked against private, loopback, link-local, documentation, multicast, and CGNAT ranges. Redirects are disabled.
- Mic and camera permissions are requested only after the matching switch is enabled. Media tracks stop when disabled.
- The optional face model is not downloaded until blink input is enabled.
- Context edits, timing profile, audit feed, and dose log stay in browser storage.

## Testing

Vitest covers adaptive threshold math, live adaptation, sub-35 ms debounce, contact chatter, all ITU letters and digits, shorthand resolution, full-mode controls, the Safety Gate, state transitions, grounded local actions, ntfy request construction, `.ics` output, SSRF checks, and deterministic tremor generation.

Playwright uses real timed `Space` keydown/keyup events to calibrate, tap `S R`, wait at the Safety Gate, confirm with a new dot, observe the `.ics` download, and verify the dispatched audit record. Its server runs with `GHOSTWIRE_DISPATCH_DRY_RUN=1`, so automated tests never send a public notification.
