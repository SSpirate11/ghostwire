## Inspiration

In 1844, the single-wire Morse telegraph proved that one line and two press lengths could carry meaningful human intent across distance. GhostWire resurrects that idea to address a modern accessibility problem.

Most digital interfaces assume accurate pointing, multiple fingers, sustained typing, or continuous speech. Those assumptions can become barriers for people with severe motor disabilities, tremor, or limited use of their hands. GhostWire starts from a different premise: **one reliable switch should be enough** to communicate, reach a caregiver, update a schedule, log medication, or control a room.

## What it does

GhostWire is a one-button AI accessibility cockpit with four interchangeable browser-native input modes:

- Spacebar keydown and keyup
- A large brass touch/click telegraph key
- Breath or hum detected with Web Audio RMS
- Optional deliberate blink input, lazy-loaded only after consent

Every source feeds the same pulse normalizer. A three-tap short–long–short calibration learns the user’s personal dot length, dash length, threshold, letter gap, word gap, and long-hold duration. Pulses below 35 milliseconds are rejected as bounce or tremor noise, and confident later presses continue adapting the timing profile.

The default Semantic Shorthand mode turns two to four Morse letters into complete actions:

- `S R` reschedules coffee with Sarah around a dentist conflict and prepares an `.ics` update
- `M D` logs the morning medication dose and drafts a caregiver check-in
- `S O S` prepares a priority-five alert to the primary emergency contact
- `W T` requests the saved room-comfort setting

Full Morse mode supports ITU A–Z, 0–9, punctuation, live letter preview, long-hold backspace, eight-dot clear, and the `AR` end-of-message prosign.

Every contact, medication, event, schedule, room setting, and endpoint comes from typed Context Memory. Each resolved action cites the exact record IDs and snippets it used. The application works with zero paid API keys through a deterministic local resolver. Optional OpenAI or Anthropic output must pass a strict schema and grounding checks before it can replace any draft text.

Most importantly, the resolver cannot send anything. Every intent must enter `SAFETY_GATE`:

- A new dot confirms
- A dash or long hold aborts
- There is no timeout or automatic confirmation

After explicit confirmation, GhostWire can send a real ntfy.sh push to a randomized session topic, download an RFC 5545 calendar update, call an optional public HTTPS webhook, or append a local medication log. The audit feed reports each channel separately.

## How we built it

GhostWire uses the Next.js App Router, strict TypeScript, React, Tailwind CSS, Web Audio API, HTML5 Canvas, MediaPipe, Zod, ntfy.sh, and local browser storage. Signal processing, calibration, Morse decoding, intent resolution, state transitions, and dispatch are framework-free TypeScript modules that can be tested independently of React.

The core flow is:

```text
Switch edge
  → Pulse normalizer
  → Adaptive calibrator
  → Morse decoder
  → Intent resolver
  → Safety Gate
  → Confirmed dispatch or abort
```

The oscilloscope renders press duration, rejected bounce, and the learned threshold at 60 FPS. Telegraph clicks and confirmation sounds are synthesized with Web Audio rather than audio files. Microphone and camera permissions remain off until their switches are enabled, and their media tracks stop when disabled.

The public deployment runs on Vercel with no environment variables. The demo data is fictional.

## How we used Kiro

Kiro shaped the development process rather than acting only as a code generator.

### Spec-driven development

The `.kiro/specs/ghostwire-cockpit/` directory contains requirements, design, and implementation tasks. Thirteen requirement groups translate accessibility and safety intent into testable acceptance criteria. The design defines the state machine, pulse pipeline, API contracts, data models, SSRF protection, error handling, and test strategy before UI components are implemented.

### Always-on steering

`ghostwire-invariants.md` keeps six engineering rules present during every change:

1. Single-switch accessibility first
2. Mandatory one-tap Safety Gate
3. Adaptive tremor calibration
4. Zero hallucinated memory
5. Reliable key-free outputs
6. Strict stack and test requirements

The steering explicitly prevents timeouts, retries, fallbacks, or demos from bypassing the Safety Gate.

### Agent hooks

Two real `PostFileSave` hooks automate maintenance:

- Changes under `src/lib/**/*.ts` run the Vitest suite
- Changes to `src/data/context.json` prompt Kiro to verify that the README shorthand table still matches the executable records

### Custom MCP server

A TypeScript MCP server over stdio exposes:

- `get_context_graph` to validate and summarize Context Memory relationships
- `simulate_tremor_taps` to generate deterministic jittered timing sequences
- `trigger_ntfy_test` for an explicitly approved external delivery test

Read-only context and test tools are auto-approved. The external notification tool deliberately is not.

### Validation

A requirement-level validation pass caught issues that a happy-path demo missed: a camera startup cancellation race, an unsafe LLM fallback, and incomplete abort auditing. Recording the final demo exposed another accessibility bug where a slow held dash was incorrectly counted as silence. The controller now pauses letter-gap advancement while any switch remains held, and a regression test preserves that behavior.

## Challenges we faced

The hardest problem was timing. A decoder normally sees a complete pulse only after release, but a person with slow motor response may hold a dash long enough to exceed a learned silence threshold. Treating held time as silence split one intended letter into multiple characters. We fixed this at the controller boundary rather than hardcoding a larger timing constant.

External action safety was another challenge. A polished draft is not proof that an action is correct. We separated resolution from authorization and enforced confirmation in the controller, client dispatcher, and server API.

Browser-native sensor lifecycle also required care. Disabling blink input while camera permission or model loading was pending could allow an old asynchronous continuation to reactivate the camera. A generation token now invalidates older startup work.

Finally, optional LLM output had to remain less trusted than Context Memory. Invalid model text now restores the complete deterministic baseline plan, not only the message.

## Accomplishments we are proud of

- Six taps can produce a 60-word grounded action, push plan, and calendar update
- Every primary workflow is operable through one binary switch
- Real ntfy and `.ics` execution work without a paid API key
- Safety Gate confirmation cannot be carried over from the final Morse tap
- Context citations remain visible before authorization
- The public app works on desktop and a 412-pixel mobile viewport
- 36 Vitest tests cover timing, debounce, decoding, grounding, state, dispatch, calendar output, and URL safety
- Two production-build Playwright flows verify dot confirmation and dash abort
- Strict TypeScript, ESLint, production build, MCP smoke test, and public deployment checks pass

## What we learned

The main lesson was that accessibility requirements need representative timing, not only representative strings. Testing that `.-.` maps to `R` is insufficient if the test never models a person holding the dash slowly.

Kiro was most effective when given durable constraints, typed context, explicit tools, and verifiable outcomes. Specs created the map, steering protected the boundaries, hooks guarded maintenance, and MCP supplied evidence. The best result came from combining those features rather than relying on a single prompt.

We also learned that user control must be a state transition, not an AI confidence score. In GhostWire, the final signal belongs to the user.

## What’s next

Next steps include testing with accessibility practitioners and switch users, adding WebHID support for dedicated adaptive-switch hardware, localization, encrypted Context Memory export, and optional self-hosted ntfy deployment. Any future workflow will retain the same mandatory Safety Gate.

## Try it

No login or API key is required.

1. Open the live application
2. Click **Simulate Tremor Input**
3. Watch GhostWire reject bounce noise, calibrate, and decode `S R`
4. Review the complete draft and exact Context Memory citations
5. Briefly press the brass key to confirm with a dot, or hold it to abort with a dash
6. Try the `M D`, `S O S`, and `W T` presets
7. Optionally enable Breath / Hum or Webcam Blink input

The public demo uses fictional contacts, addresses, medications, and medical notes.
