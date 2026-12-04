# Resurrecting the Single-Wire Telegraph with Kiro: Building GhostWire

> This post was written as part of the Kiroween 2026 hackathon.

In 1844, the Morse telegraph showed how much a person could communicate through one wire and two signal lengths. GhostWire asks what that idea could become today for someone who cannot reliably use a keyboard, touchscreen, mouse, or continuous speech.

GhostWire is a one-button accessibility cockpit for people with severe motor disabilities, tremor, and hands-limited environments. A user can operate its primary workflow with only a Spacebar, a large on-screen brass key, a breath or hum, or an optional deliberate blink. Short and long presses become Morse dots and dashes. Two to four shorthand letters expand into complete, useful actions grounded in the user's own Context Memory.

The live application is available at https://ghostwire-eight.vercel.app, and the public source is at https://github.com/SSpirate11/ghostwire.

## Why resurrect Morse?

Many digital products quietly assume accurate pointing, multiple fingers, sustained typing, or reliable speech. Those assumptions exclude people with ALS, cerebral palsy, spinal-cord injury, advanced tremor, and people whose hands are occupied by their environment.

Morse is a useful starting point because it reduces input to a binary switch. GhostWire keeps that physical simplicity but removes the burden of spelling every sentence. For example, six intentional taps for S R can draft a warm reschedule message, identify a calendar conflict, find the next available day, and prepare an updated calendar file.

The important part is that the user remains in control. The resolved action cannot send itself.

## One timing engine for every switch

Every input mode feeds the same pulse normalizer:

- Spacebar keydown and keyup
- Pointer or touch input on the brass telegraph key
- Web Audio RMS detection for breath and hum
- Lazy-loaded MediaPipe blink detection

GhostWire does not use a fixed words-per-minute boundary. The user calibrates with short, long, short. The engine calculates a personal dot/dash threshold from those taps, derives letter and word gaps, rejects pulses shorter than thirty-five milliseconds, and continues adapting from confident presses.

That distinction matters for people with tremor or slow motor response. The interface must adapt to the person rather than require the person to match a standard telegraph operator.

## Safety before automation

The core state sequence is:

`IDLE → CALIBRATING → TAPPING → RESOLVING → SAFETY_GATE → DISPATCHED | ABORTED`

Every resolved intent stops at `SAFETY_GATE`. A new dot confirms. A dash or long hold aborts. There is no timeout and no automatic confirmation.

The protection exists at several layers. The controller validates the confirming press against the open gate. The client dispatcher checks that the confirmation belongs to the exact intent. The dispatch API rejects missing or malformed confirmation independently. Automated demo presets and tremor simulation also stop at the gate.

After confirmation, GhostWire can send a real ntfy.sh push notification, download an RFC 5545 calendar update, call an optional public HTTPS webhook, or append a medication log. Each channel appears separately in the audit feed.

## Grounding instead of invented memory

GhostWire's Context Memory contains typed contacts, medications, schedules, events, endpoints, room settings, preferences, and shortcuts. Every record has an ID, and every resolved action returns citations with the exact IDs and snippets it used.

The application works without paid keys through a deterministic local resolver. If an OpenAI or Anthropic key is configured, the language model can improve the draft, but it cannot choose arbitrary endpoints. Its response must pass a strict schema and grounding check. Unknown IDs, recipients, names, phone numbers, URLs, times, doses, and temperatures cause the application to discard the draft and return to the deterministic plan.

## How Kiro changed the build process

My favorite part of Kiro was not code completion. It was making the development process programmable.

### Spec-driven development

I started with three linked documents under `.kiro/specs/ghostwire-cockpit/`:

1. Requirements expressed as user stories and acceptance criteria
2. A design covering architecture, state transitions, data models, APIs, security, and testing
3. An implementation plan traced back to those requirements

That structure kept the work focused. It also made safety requirements reviewable before implementation instead of discovering them after the UI was complete.

### Always-on steering

The workspace steering file defined engineering invariants:

- Every primary workflow remains operable through one switch
- Every resolved intent enters the Safety Gate
- Timing boundaries remain adaptive
- Personal facts must come from Context Memory
- The demo must work without paid API keys
- Signal and state behavior require automated tests

Steering turned these constraints into persistent context for every change.

### Agent hooks

Two Kiro hooks automate maintenance work. Changes under `src/lib/` run the Vitest suite, protecting timing, debounce, decoder, and Safety Gate behavior. Changes to `src/data/context.json` prompt Kiro to verify that the README shorthand documentation still matches the real records.

### A custom MCP server

GhostWire includes a TypeScript MCP server with three tools:

- `get_context_graph` validates and summarizes Context Memory relationships
- `simulate_tremor_taps` produces deterministic jittered timings for calibrator testing
- `trigger_ntfy_test` performs an explicitly approved push-delivery test

The first two tools are safe to auto-approve. The external notification tool deliberately requires approval.

## Bugs the process caught

The structured workflow found issues that a polished screenshot would not reveal.

A validation pass caught a webcam lifecycle race where disabling the blink switch during model startup could allow the camera to reactivate later. Another check found that rejected language-model output could still influence a Full Morse dispatch plan. Both were fixed and covered by focused tests.

The automated demo recording exposed a subtler accessibility bug. The decoder continued counting silence while a slow dash was physically held. For a sufficiently slow user, that could commit the previous dot too early and split one intended letter into several. The controller now pauses letter-gap advancement while any switch remains held, and a regression test preserves the behavior.

## The result

GhostWire now has thirty-six unit tests and two production-build Playwright flows. It runs with zero environment variables, generates a randomized session topic, and keeps microphone and camera permissions off until the user enables them.

The project combines an old communication mechanism with current browser APIs, grounded intent resolution, and real output channels. The point is not to make the telegraph nostalgic. It is to recover the power of a minimal input channel and put it in service of user autonomy.

One switch. A few taps. The final say.
