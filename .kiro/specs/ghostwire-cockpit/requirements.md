# Requirements Document: GhostWire Accessibility Cockpit

## Introduction

GhostWire is a Kiroween Resurrection-track web app that brings back the 1844 single-wire Morse telegraph as a one-button AI accessibility cockpit for people with severe motor disabilities, tremor, or limited use of their hands. A user presses one switch (Spacebar, an on-screen brass telegraph key, breath/hum into a microphone, or an optional eye blink). GhostWire learns the user's personal timing, decodes Morse shorthand or full Morse, expands it into a complete action using only the user's own Context Memory, and holds every outgoing action at a Safety Gate until the user confirms it with one more tap.

All requirements are bound by the always-on steering file `.kiro/steering/ghostwire-invariants.md`.

## Glossary

- **Switch**: any single binary input source (keyboard, pointer, mic, blink, or simulated replay).
- **Press**: one down/up cycle of a switch after debounce.
- **Dot / Dash**: a press shorter / longer than the user's personal threshold.
- **Long hold**: a press far longer than a dash, used as backspace.
- **Timing Profile**: the learned dot length, dash length, threshold, letter gap, word gap and long-hold length.
- **Shorthand**: a 2-4 letter Morse code (such as `S R`) defined in Context Memory that expands into a full action.
- **Context Memory**: the user's personal records (contacts, medications, events, endpoints, room, notes, preferences, shortcuts), seeded from `src/data/context.json` and editable in the browser.
- **Intent**: the resolved action, drafted message, dispatch plan, citations and efficiency metric.
- **Safety Gate**: the `SAFETY_GATE` state where an intent waits for explicit confirm (dot) or abort (dash).
- **Session topic**: a random ntfy.sh topic (`ghostwire-<8 chars>`) generated once per browser session.

## Requirements

### Requirement 1: Unified single-switch input

**User Story:** As a user with severe motor impairment, I want to drive GhostWire with whichever single switch I can use, so that I never need a mouse, multi-key shortcut or text field.

#### Acceptance Criteria

1. WHEN the user presses and releases the Spacebar THEN the system SHALL register one press with its duration.
2. WHEN the user presses and releases the on-screen brass telegraph key with mouse, touch, pen or an adaptive switch that emulates a click THEN the system SHALL register one press with its duration.
3. IF focus is in a text field, text area, select or content-editable element THEN the system SHALL ignore the Spacebar as a switch.
4. WHEN the Spacebar is used as a switch THEN the system SHALL prevent the browser's default action so a focused button is not activated.
5. IF a key auto-repeat event arrives while the Spacebar is held THEN the system SHALL ignore it.
6. IF one switch is already held THEN the system SHALL ignore presses from other switches until it is released.
7. WHEN the window loses focus during a press THEN the system SHALL release the press so it cannot stick.
8. The system SHALL feed all switch sources into one shared press normalizer, so every downstream feature behaves the same regardless of source.
9. The system SHALL make every primary workflow (calibrate, enter shorthand, confirm or abort at the Safety Gate) operable with a single switch alone.

### Requirement 2: Tremor debounce

**User Story:** As a user with tremor, I want accidental micro-presses and contact chatter ignored, so that my shaking does not type extra symbols.

#### Acceptance Criteria

1. IF a press lasts less than 35 ms THEN the system SHALL discard it as a bounce and SHALL NOT count it as a tap.
2. IF a switch is released and pressed again within 35 ms THEN the system SHALL merge both into one continuous press.
3. WHEN a bounce is discarded THEN the oscilloscope SHALL show it as a rejected pulse.

### Requirement 3: Breath/hum microphone switch

**User Story:** As a user who cannot press buttons reliably, I want to puff or hum into my microphone as a switch, so that I can use GhostWire hands-free.

#### Acceptance Criteria

1. The mic switch SHALL be off by default and SHALL request microphone permission only when the user enables it.
2. WHEN the mic switch is enabled THEN the system SHALL measure the ambient noise floor for 2 seconds before listening.
3. WHEN the user selects recalibrate THEN the system SHALL repeat the 2-second noise-floor measurement.
4. WHILE listening, WHEN the RMS level rises above the noise floor plus a sensitivity margin THEN the system SHALL register a switch press, and WHEN it falls below that level minus a hysteresis band THEN the system SHALL release it.
5. The system SHALL let the user adjust the sensitivity margin.
6. The system SHALL show a live dB meter with the noise floor and trigger threshold marked.
7. The system SHALL disable browser noise suppression and automatic gain control on the mic stream so quiet breath sounds are not removed.
8. WHILE the mic switch is enabled, the system SHALL mute its own click and chime sounds so they cannot trigger the mic.
9. IF microphone access is denied or fails THEN the system SHALL show the error and keep the other switches working.

### Requirement 4: Optional webcam blink switch

**User Story:** As a user who can only move my eyes reliably, I want to use a deliberate blink as a switch.

#### Acceptance Criteria

1. The blink switch SHALL be off by default.
2. The system SHALL NOT download the blink detection code or face model until the user enables the blink switch.
3. WHEN enabled THEN the system SHALL request camera permission and show a small live preview.
4. IF the eyes stay closed for less than 200 ms THEN the system SHALL treat it as a natural blink and ignore it.
5. WHEN the eyes stay closed for at least 200 ms THEN the system SHALL register a press starting at the moment the eyes closed, and SHALL release it when the eyes open.
6. IF no face is detected THEN the system SHALL release any held press and show a "no face" status.
7. WHEN the user disables the blink switch THEN the system SHALL stop the camera.

### Requirement 5: 3-tap adaptive calibration

**User Story:** As a user whose speed differs from standard Morse timing, I want GhostWire to learn my personal dot/dash boundary, so that it fits my body instead of a fixed WPM.

#### Acceptance Criteria

1. The system SHALL NOT use fixed WPM-based dot/dash boundaries.
2. WHEN calibration starts THEN the system SHALL ask for three taps: short, long, short.
3. IF the long tap is less than 1.5 times the longer short tap THEN the system SHALL reject the calibration, explain why, and restart it.
4. WHEN calibration succeeds THEN the system SHALL set the dot/dash threshold to the geometric mean of the average short tap and the long tap.
5. WHEN calibration succeeds THEN the system SHALL derive the letter gap, word gap and long-hold length from the learned timing.
6. WHEN a press is classified confidently (outside a ±15% band around the threshold) THEN the system SHALL adapt the profile toward it with a moving average.
7. IF an adaptation would make the dash shorter than 1.5 times the dot THEN the system SHALL skip that adaptation.
8. The system SHALL save the Timing Profile in localStorage and restore it on the next visit.
9. The system SHALL let the user recalibrate at any time.
10. WHILE no profile exists, WHEN the user makes the first press from `IDLE` THEN the system SHALL enter `CALIBRATING` and count that press as calibration tap 1.

### Requirement 6: Shorthand mode (default)

**User Story:** As a user who tires quickly, I want 2-4 Morse letters to expand into complete messages and actions, so that I can do a lot with very few taps.

#### Acceptance Criteria

1. The system SHALL start in Shorthand mode.
2. The system SHALL read shorthand codes from the Context Memory `shortcuts` records, not from code.
3. The seeded Context Memory SHALL define:
   - `S R` (`... .-.`): draft a polite reschedule message to Sarah citing the dentist conflict, plus an `.ics` update.
   - `M D` (`-- -..`): log the morning medication dose and send a caregiver check-in citing the medication schedule.
   - `S O S` (`... --- ...`): send an urgent alert to the primary emergency contact.
   - `W T` (`.-- -`): send a smart-room temperature/comfort webhook.
4. WHEN silence after the last press reaches the letter gap THEN the system SHALL commit the pending symbols as a letter.
5. WHEN the committed letters exactly match a code and no longer code starts with them THEN the system SHALL submit immediately.
6. WHEN four letters have been committed THEN the system SHALL submit.
7. WHEN silence reaches the word gap after at least one letter THEN the system SHALL submit what has been entered.
8. IF the submitted letters match no shortcut THEN the system SHALL show "no match" with the known codes and return to tapping without reaching the Safety Gate.
9. The system SHALL show the live symbols, a preview of the letter they would form, and which shortcuts are still possible.

### Requirement 7: Full Morse mode

**User Story:** As a user who needs to say something not covered by a shortcut, I want to spell free text in Morse.

#### Acceptance Criteria

1. The system SHALL decode all ITU letters A-Z and digits 0-9, plus common ITU punctuation.
2. WHEN silence reaches the letter gap THEN the system SHALL commit the letter, and WHEN it reaches the word gap THEN the system SHALL insert a single space.
3. The system SHALL show a live preview of the current letter and the decoded text.
4. WHEN the user makes a long hold THEN the system SHALL delete the pending symbols, or the last letter if no symbols are pending.
5. WHEN the user enters the ITU error signal (8 dots) THEN the system SHALL clear the whole message.
6. WHEN the user enters the end-of-message prosign AR (`.-.-.`) THEN the system SHALL submit the text.
7. IF a symbol sequence is not a valid code THEN the system SHALL discard it and show it as invalid.
8. Long hold SHALL also work as backspace in Shorthand mode.

### Requirement 8: Context Memory

**User Story:** As a user, I want GhostWire to know my people, medications, schedule and devices, and to let me correct them, so that drafts are accurate and personal.

#### Acceptance Criteria

1. The system SHALL seed realistic context in `src/data/context.json` covering contacts, medications, calendar events, the caregiver push topic, the webhook URL, room comfort settings, home address, medical notes, preferences and shortcuts.
2. Every Context Memory record SHALL have a unique ID.
3. Calendar events SHALL use day offsets relative to today so the seeded demo never goes stale.
4. The system SHALL provide a Context Memory drawer where the user can edit records and save them to localStorage.
5. WHEN the user saves THEN the system SHALL validate the context (field formats and that every referenced ID exists) and SHALL reject invalid edits with readable errors.
6. The system SHALL let the user reset Context Memory to the seed.
7. IF stored context is invalid on load THEN the system SHALL fall back to the seed and tell the user.

### Requirement 9: Context-grounded intent resolution

**User Story:** As a user and as a caregiver, I want every drafted action to be built only from real Context Memory, so that GhostWire never makes up a person, dose, time or address.

#### Acceptance Criteria

1. The system SHALL expose `POST /api/resolve`, which receives the input, the current Context Memory, the browser's local date and time, and the session topic.
2. The system SHALL validate the request body at the API boundary and reject invalid or oversized bodies.
3. IF neither `OPENAI_API_KEY` nor `ANTHROPIC_API_KEY` is set THEN the system SHALL resolve with a deterministic local resolver.
4. IF an LLM key is set THEN the system SHALL call that provider with a strict JSON schema, using OpenAI first if both are set.
5. The system SHALL build the dispatch plan (endpoints, topics, `.ics`, webhook payload) deterministically from Context Memory, never from LLM output.
6. IF the LLM output fails the schema, cites unknown memory IDs, names an unknown recipient, or mentions a phone number, URL, time, dose or temperature that is not in Context Memory THEN the system SHALL discard it, use the local draft, and say why.
7. IF the LLM call fails or times out THEN the system SHALL use the local resolver and say so.
8. IF the input is Shorthand and the code is unknown THEN the system SHALL NOT ask the LLM to guess its meaning.
9. The response SHALL include the action type, drafted message, recipient, cited memory records (ID, kind, label and snippet), dispatch plan, which resolver was used, and a Tap Efficiency Metric.
10. The Tap Efficiency Metric SHALL report taps used, message word count and outputs, for example `6 taps → 52-word reschedule message + push notification + .ics update`.
11. Date and time calculations SHALL use the browser's local clock, never the server's time zone.
12. For `S R`, the system SHALL propose the same time on the next day with no conflicting event, and cite any events it skipped.

### Requirement 10: Safety Gate state machine

**User Story:** As a user, I want nothing to leave GhostWire until I explicitly confirm it, so that an accidental tap or an AI mistake never alerts anyone.

#### Acceptance Criteria

1. The system SHALL implement the states `IDLE → CALIBRATING → TAPPING → RESOLVING → SAFETY_GATE → DISPATCHED | ABORTED` and SHALL reject any other transition.
2. WHEN an intent is resolved THEN the system SHALL enter `SAFETY_GATE` and show the full draft, recipient, outputs and cited memory before anything is sent.
3. WHILE in `SAFETY_GATE`, WHEN the user taps a dot THEN the system SHALL confirm and dispatch.
4. WHILE in `SAFETY_GATE`, WHEN the user taps a dash or long hold THEN the system SHALL abort without sending anything.
5. WHILE in `SAFETY_GATE`, the system SHALL ignore any press that began before the gate opened or within 400 ms after it opened.
6. The system SHALL NOT dispatch from any code path, timeout, retry, fallback, demo preset or simulation without an explicit dot confirmation.
7. The dispatch functions on the client and the `/api/dispatch` route SHALL each reject a dispatch that lacks a valid confirmation for that exact intent.
8. WHILE in `RESOLVING`, the system SHALL ignore presses.
9. WHEN in `DISPATCHED` or `ABORTED`, a new press SHALL start a new sequence in `TAPPING`.

### Requirement 11: External dispatch

**User Story:** As a caregiver or a judge, I want to receive real notifications and files, so that GhostWire visibly does something in the real world without paid keys.

#### Acceptance Criteria

1. WHEN a browser session starts THEN the system SHALL generate a random topic `ghostwire-<8 chars>` and keep it for that session.
2. The system SHALL show a one-click "Open Live Receiver (ntfy.sh/app)" link that opens the session topic in the ntfy web app.
3. IF Context Memory sets its own push topic THEN the system SHALL use that topic instead of the session topic.
4. WHEN a confirmed intent is dispatched THEN `/api/dispatch` SHALL `POST https://ntfy.sh/<topic>` with `Title`, `Priority` and `Tags` headers and the message as the body.
5. SOS alerts SHALL use ntfy priority 5.
6. WHEN a confirmed intent includes a schedule change THEN the system SHALL download a valid RFC 5545 `.ics` file with the updated event.
7. IF Context Memory has a webhook URL THEN `/api/dispatch` SHALL POST a JSON payload to it.
8. The webhook URL SHALL be HTTPS only, and the server SHALL refuse private, loopback and link-local addresses.
9. WHEN `MED_CHECKIN` is dispatched THEN the system SHALL append the dose to a local medication log.
10. The system SHALL show a Dispatched Audit Feed with time, intent, and per-channel result (sent, failed, skipped) for every dispatched or aborted intent.
11. IF one channel fails THEN the system SHALL still attempt the others and report each result.
12. WHEN `GHOSTWIRE_DISPATCH_DRY_RUN=1` is set THEN `/api/dispatch` SHALL perform all validation, including the confirmation check, but SHALL NOT send network traffic.

### Requirement 12: 1844 brass and cathode oscilloscope UI

**User Story:** As a judge, I want a polished, legible interface that shows how the engine works, so that I understand GhostWire in seconds.

#### Acceptance Criteria

1. The UI SHALL use a dark obsidian and warm amber/brass style that meets WCAG AA contrast for text.
2. The UI SHALL show a large brass telegraph key that glows while pressed.
3. The UI SHALL show a 60 fps canvas oscilloscope that draws each press, rejected bounces, the live calibrated dot/dash threshold line, and the mic level when the mic switch is on.
4. The system SHALL play a mechanical relay click on press and release, a chime on confirm and a low tone on abort, using the Web Audio API.
5. The UI SHALL provide a mute toggle and remember it.
6. The UI SHALL show a 3-step progress guide `1. Calibrate → 2. Tap Shorthand → 3. Safety Gate` that highlights the current step.
7. The UI SHALL show cited Context Memory cards and an Efficiency Counter badge for the current intent.
8. The UI SHALL provide a "Simulate Tremor Input" button that replays realistic jittered timings (including at least one bounce) through the same engine: calibration, then a shorthand code, ending at the Safety Gate.
9. The UI SHALL provide demo preset buttons for `S R`, `M D`, `S O S` and `W T` that replay the code through the same engine.
10. The simulation and presets SHALL stop at the Safety Gate and SHALL NOT confirm on the user's behalf.
11. The UI SHALL announce state changes and the drafted message to screen readers through a live region.
12. The UI SHALL respect `prefers-reduced-motion` for decorative animation.

### Requirement 13: Stack and testing

**User Story:** As a maintainer, I want a standard stack with automated tests, so that the safety and decoding logic stays correct.

#### Acceptance Criteria

1. The app SHALL use Next.js App Router, TypeScript in strict mode, Tailwind CSS and the Web Audio API.
2. Vitest unit tests SHALL cover: adaptive threshold math, the 35 ms debounce, full Morse decoding, shorthand decoding, and Safety Gate enforcement (dispatch is rejected unless confirmed).
3. A Playwright E2E test SHALL use timed Spacebar keydown/keyup to go from idle, through calibration and shorthand, to the Safety Gate, confirm with a dot, and see the entry in the Dispatched Audit Feed.
4. The app SHALL build and run with zero API keys.
