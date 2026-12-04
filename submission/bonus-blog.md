---
title: The Dash That Broke My Morse Decoder: Building GhostWire with Kiro
published: false
description: How specs, steering, hooks, and MCP turned an 1844 telegraph into a one-switch accessibility cockpit—and caught the bug a polished demo missed.
tags: kiro, accessibility, nextjs, webdev
cover_image: https://raw.githubusercontent.com/SSpirate11/ghostwire/main/submission/assets/ghostwire-blog-cover.png
---

> This article is being published as part of the **Kiroween 2026 hackathon**.

The polished demo had already passed. Six Morse taps became a sixty-word message. The Safety Gate stopped every external action until a fresh dot confirmed it. The tests were green.

By that point, I had already moved on to recording the submission video. I clicked the `S O S` preset one more time to capture the abort flow—and GhostWire answered with fragments like `S T` instead.

The problem was not the Morse table. It was time itself: while a user held a slow dash, the decoder kept counting that held time as silence. For a sufficiently slow motor response, the previous dot could be committed before the dash was released.

That bug became my clearest lesson from building GhostWire with Kiro: accessibility requirements cannot remain good intentions. They need to become specs, persistent steering, automated checks, and tools that expose the real state of the system.

![GhostWire blog cover](https://raw.githubusercontent.com/SSpirate11/ghostwire/main/submission/assets/ghostwire-blog-cover.png)

## TL;DR

- **GhostWire** resurrects the 1844 single-wire Morse telegraph as a one-button accessibility cockpit.
- Spacebar, touch, breath/hum, and optional blink input all feed one adaptive timing engine.
- Two to four Morse letters expand into useful actions grounded in typed Context Memory.
- Every resolved action stops at a mandatory dot-confirm / dash-abort Safety Gate.
- The deployed demo works with zero paid API keys.
- Kiro specs, steering, hooks, and a custom MCP server shaped the implementation and helped catch failures beyond the happy path.

**Try it:** https://ghostwire-eight.vercel.app<br>
**Source:** https://github.com/SSpirate11/ghostwire

## Why bring Morse back?

Most interfaces quietly assume accurate pointing, several fingers, sustained typing, or continuous speech. Those assumptions exclude people with ALS, cerebral palsy, spinal-cord injury, advanced tremor, and anyone working in a hands-limited environment.

The telegraph offers a different starting point: one binary switch and duration.

GhostWire accepts input from:

- Spacebar keydown and keyup
- A large on-screen brass telegraph key
- Breath or hum detected through Web Audio RMS
- An optional deliberate blink using a lazy-loaded face model

All four modes produce the same normalized pulse. That means the primary workflow does not change when the physical input changes.

![GhostWire cockpit](https://raw.githubusercontent.com/SSpirate11/ghostwire/main/submission/assets/ghostwire-cockpit.png)

## The user should not have to match the machine

Traditional Morse training often starts with a fixed words-per-minute speed. That would defeat the point here.

GhostWire asks for three calibration taps: short, long, short. From those taps it learns a personal dot length, dash length, threshold, letter gap, word gap, and long-hold duration. Presses below thirty-five milliseconds are rejected as bounce or tremor noise. Confident later presses continue adapting the profile.

One of the requirements says, in effect:

> IF a press is shorter than 35 ms, THEN discard it as bounce and do not count it as a tap.

That sentence became calibrator logic, oscilloscope behavior, unit tests, and a Kiro hook that reruns the signal suite when core TypeScript changes.

## Six taps should create value, not just text

The default mode is semantic shorthand. The seeded Context Memory defines:

| Code | Morse | Action |
|---|---|---|
| `S R` | `... .-.` | Reschedule coffee with Sarah around a dentist conflict and prepare an `.ics` update |
| `M D` | `-- -..` | Log the morning medication dose and draft a caregiver check-in |
| `S O S` | `... --- ...` | Prepare a priority-five alert to the primary emergency contact |
| `W T` | `.-- -` | Request the saved room comfort setting |

The resolver cannot invent the person, medication, schedule, event, or endpoint. Each output cites the exact Context Memory IDs it used.

For `S R`, six intentional taps produce a full message, a push-notification plan, and a calendar update. In the current demo that is **6 taps → 60 words + push + `.ics`**.

## The Safety Gate is not an AI suggestion

A generated message can be wrong even when it sounds polished. GhostWire therefore separates resolving from dispatching:

```text
IDLE
  → CALIBRATING
  → TAPPING
  → RESOLVING
  → SAFETY_GATE
  → DISPATCHED | ABORTED
```

Every resolved intent enters `SAFETY_GATE`. A new dot confirms. A dash or long hold aborts. There is no timeout and no auto-confirm path.

The protection is enforced three times:

1. The controller checks that the confirming press began after the gate armed.
2. The browser dispatcher validates the intent ID and gate nonce before any side effect.
3. `/api/dispatch` independently rejects missing, malformed, dash, or different-intent confirmation.

Demo presets and tremor simulation also stop at the gate.

![GhostWire Safety Gate](https://raw.githubusercontent.com/SSpirate11/ghostwire/main/submission/assets/ghostwire-safety-gate.png)

After confirmation, GhostWire can post to a randomized ntfy.sh topic, download an RFC 5545 calendar file, call an optional public HTTPS webhook, or append a local medication log. The audit feed reports every channel separately.

## How Kiro shaped the build

I'll be honest: I did not want “built with AI” to become a polite way of saying “the model wrote a lot of code and I hoped it worked.” I wanted Kiro's features to change how decisions survived across the project.

| Kiro capability | Concrete artifact | What it changed |
|---|---|---|
| Spec-driven development | `requirements.md`, `design.md`, `tasks.md` | Made accessibility, dispatch, grounding, and error behavior testable before implementation |
| Always-on steering | `ghostwire-invariants.md` | Kept single-switch operation, adaptive timing, citations, and Safety Gate enforcement present during every change |
| Agent hooks | `verify-morse-safety.json`, `sync-shorthand-docs.json` | Reran tests after core edits and kept the README shorthand table aligned with real memory records |
| Custom MCP server | Context graph, tremor simulator, explicit ntfy test tool | Let Kiro inspect typed relationships and generate deterministic signal data instead of guessing |
| Validation pass | Requirement-level inspection after implementation | Found the camera cancellation race, unsafe LLM fallback, and incomplete abort audit |

### Specs before components

The spec has thirteen requirement groups. Each user story has acceptance criteria, and the design maps those criteria to framework-free TypeScript modules.

That mattered because “make it accessible” is too vague. “Every primary workflow must be operable through one binary switch” can be checked. “No timeout may leave `SAFETY_GATE`” can be checked. “Every personal fact must cite a real memory ID” can be checked.

The task plan then linked implementation work back to those requirements. It prevented the polished UI from becoming the definition of done.

### Steering as an engineering contract

The always-included steering document made six rules persistent:

1. Single-switch accessibility first
2. Mandatory one-tap Safety Gate
3. Adaptive tremor calibration
4. Zero hallucinated memory
5. Key-free external dispatch support
6. Strict stack and test requirements

The most useful effect was refusal pressure. If a convenient implementation would weaken the gate or hardcode a timing boundary, the agent had to flag the conflict rather than quietly optimize around it.

### Hooks for maintenance, not decoration

One hook runs `npx vitest run` after Kiro saves a core library TypeScript file. Another notices changes to `src/data/context.json` and asks Kiro to compare the public shorthand examples against the actual shortcut records.

Those workflows are small, but they protect two likely failure modes: signal regressions and documentation that drifts away from executable context.

### MCP for typed evidence

The custom TypeScript MCP server exposes three tools:

- `get_context_graph` reads and validates `context.json`, then returns records and reference edges.
- `simulate_tremor_taps` creates deterministic jitter, bounce, and press timings for the real calibrator.
- `trigger_ntfy_test` sends a deliberately approved external test and is never auto-approved.

The distinction matters. Read-only context and deterministic test data can be automatic. External side effects should remain explicit.

## What the validation pass caught

Three findings changed the product after it already looked finished.

### 1. Camera startup could outlive “off”

If a user disabled blink input while camera permission or the MediaPipe model was still loading, the asynchronous continuation could later restart the camera. A generation token now invalidates every older startup continuation, and a unit test verifies the track remains stopped.

### 2. Rejected model output could retain influence

In Full Morse mode, a rejected language-model draft could still leave behind its selected action or recipient. The fallback now restores the original deterministic baseline plan. Invented recipient names and ungrounded doses have direct regression tests.

### 3. A held dash was being counted as silence

This was the recording bug. The decoder receives a complete pulse only after release. While the switch was down, a regular timer still advanced the pending letter's silence gap. A slow dash plus the pause before it could exceed the learned letter gap.

The fix is conceptually small:

```ts
this.normalizer.tick(now);

if (this.state === "TAPPING" && this.normalizer.activeSource === null) {
  this.handleDecoderEvents(this.decoder.tick(now));
}
```

A held or release-debouncing switch has already ended the silence interval, even if its final duration is not known yet. A regression test now enters `R` with a deliberately slow dash and verifies that it remains `.-.`, not `E N`.

This is why accessibility testing needs representative timing, not only representative strings.

## What Kiro did—and what it never gets to do

Kiro helped structure requirements, implement modules, create tools, review behavior, and diagnose failures.

Kiro does **not** get authority to dispatch a user's intent.

The deterministic resolver works without a model. Optional model output is treated as an untrusted draft. The Safety Gate remains a user-controlled state transition, not an AI confidence score.

That boundary is the product.

## Verification

The current project has:

- 36 Vitest unit tests
- 2 production-build Playwright flows
- Strict TypeScript and ESLint checks
- A zero-environment-variable deployment path
- Public HTTPS microphone and camera lifecycle tests
- Real ntfy delivery and `.ics` download verification through the Safety Gate
- A responsive Pixel 7 layout check

The public demo uses fictional contacts, addresses, medications, and medical notes.

## Try GhostWire in one minute

1. Open https://ghostwire-eight.vercel.app.
2. Click **Simulate Tremor Input**.
3. Watch the scope reject bounce noise and learn the timing profile.
4. Review the `S R` draft and exact memory citations.
5. Tap a short dot to confirm, or hold for a dash to abort.
6. Try breath/hum or optional blink input if your browser grants permission.

No login and no paid API key are required.

## What I learned

What surprised me most was where the final accessibility bug appeared: not while I was implementing the decoder, but while I was producing the demo video. That changed how I think about “done.” A green suite matters, but representative behavior—and one more realistic attempt—matters just as much.

The telegraph was not interesting because it was old. It was interesting because it proved that a constrained channel can still carry meaningful intent.

Kiro was most valuable for the same reason. The strongest results came not from giving the agent unlimited freedom, but from giving it durable constraints, inspectable context, explicit tools, and tests that represented the user's body rather than an idealized input stream.

GhostWire started as a resurrection project. It ended as a reminder: when software acts on someone's behalf, the final signal should still belong to them.

**Live app:** https://ghostwire-eight.vercel.app<br>
**GitHub:** https://github.com/SSpirate11/ghostwire<br>
**Category:** Kiroween 2026 — Resurrection
