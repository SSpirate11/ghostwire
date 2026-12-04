# Social Blitz post

Publish this during the submission period. Keep `#KiroweenHackathon26` at the very beginning, then add the published post URL to Devpost.

## Recommended LinkedIn version

#KiroweenHackathon26

I brought the 1844 single-wire Morse telegraph back to life as GhostWire, a one-button AI accessibility cockpit for people with severe motor disabilities, tremor, or hands-limited environments.

A Spacebar, brass touch key, breath or hum, or deliberate blink feeds one adaptive timing engine. Six Morse taps can become a complete, context-grounded message and real action, but nothing leaves the app until the user explicitly confirms with a dot at the Safety Gate. A dash cancels every planned output.

My favorite thing about Kiro is that it let me turn accessibility and safety intent into executable engineering guardrails instead of relying on prompts alone:

• Specs traced user stories into architecture, tasks, and tests.
• Always-on steering protected single-switch access, adaptive timing, grounded memory, and the mandatory Safety Gate.
• Hooks reran the signal and state-machine tests after core changes.
• A custom MCP server exposed the Context Memory graph and deterministic tremor timings directly inside Kiro.

That workflow changed how I approached development. I stopped treating the AI as a code generator and started treating requirements, invariants, tools, and verification as one system. It also caught real issues: a webcam startup cancellation race, an unsafe LLM fallback path, and a slow held dash that could be mistaken for silence.

Live demo: https://ghostwire-eight.vercel.app
Source: https://github.com/SSpirate11/ghostwire

#Kiro #Accessibility #AssistiveTechnology #MorseCode #NextJS

## Short version for X

#KiroweenHackathon26 I used Kiro specs, steering, hooks and MCP to build GhostWire: an adaptive one-switch Morse accessibility cockpit with grounded memory and a mandatory Safety Gate. Kiro turned safety intent into tested guardrails. https://ghostwire-eight.vercel.app
