"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CONTEXT_STORAGE_KEY,
  DEFAULT_CONTEXT,
  loadStoredContext,
  validateContext,
  type ContextMemory,
} from "@/lib/agent/context";
import { resolveLocally } from "@/lib/agent/localResolver";
import { localClock } from "@/lib/agent/time";
import type { ResolveRequest, ResolveResponse } from "@/lib/agent/types";
import { TelegraphAudio } from "@/lib/audio/telegraphAudio";
import { browserDownload, dispatchConfirmed } from "@/lib/dispatch/client";
import { generateSessionTopic, TOPIC_RE } from "@/lib/dispatch/ntfy";
import { GhostWireController, type AuditEntry } from "@/lib/engine/controller";
import { isValidProfile, type TimingProfile } from "@/lib/morse/calibrator";
import type { DecoderMode, Submission } from "@/lib/morse/decoder";
import { generateTremorTaps } from "@/lib/morse/tremorSim";
import { attachKeyboardSwitch } from "@/lib/switches/keyboard";
import { MicSwitch, type MicStatus } from "@/lib/switches/micSwitch";
import type { BlinkStatus, BlinkSwitch } from "@/lib/switches/blinkSwitch";
import { browserStorage, readJson, STORAGE_KEYS, writeJson } from "@/lib/storage";

export interface ResolverInfo {
  resolver: "local" | "openai" | "anthropic";
  dryRun: boolean;
}

const IDLE_MIC: MicStatus = { phase: "stopped", db: -100, thresholds: null, active: false };

class CockpitBridge {
  #context: ContextMemory = DEFAULT_CONTEXT;
  #topic = "";
  #audio: TelegraphAudio | null = null;

  getContext = () => this.#context;
  setContext = (context: ContextMemory) => { this.#context = context; };
  getTopic = () => this.#topic;
  setTopic = (topic: string) => { this.#topic = topic; };
  createAudio = (muted: boolean) => {
    this.#audio?.dispose();
    this.#audio = new TelegraphAudio();
    this.#audio.setMuted(muted);
  };
  click = (down: boolean) => this.#audio?.click(down);
  confirm = () => this.#audio?.chime();
  abort = () => this.#audio?.abort();
  setMuted = (muted: boolean) => this.#audio?.setMuted(muted);
  setSuppressed = (suppressed: boolean) => this.#audio?.setSuppressed(suppressed);
  dispose = () => this.#audio?.dispose();
}

export function useCockpit() {
  const [bridge] = useState(() => new CockpitBridge());
  const micRef = useRef<MicSwitch | null>(null);
  const micStatusRef = useRef<MicStatus>(IDLE_MIC);
  const blinkRef = useRef<BlinkSwitch | null>(null);

  const [controller] = useState(
    () =>
      new GhostWireController({
        resolve: (sub) => resolveSubmission(sub, bridge.getContext(), bridge.getTopic()),
        dispatch: (intent, confirmation, ticket) =>
          dispatchConfirmed(intent, confirmation, ticket, {
            download: browserDownload,
            appendMedLog: (entry) => {
              const local = browserStorage("local");
              const log = readJson<unknown[]>(local, STORAGE_KEYS.medLog) ?? [];
              writeJson(local, STORAGE_KEYS.medLog, [{ ...entry, loggedAt: Date.now() }, ...log].slice(0, 200));
            },
          }),
        sounds: {
          press: bridge.click,
          confirm: bridge.confirm,
          abort: bridge.abort,
        },
        saveProfile: (p) => writeJson(browserStorage("local"), STORAGE_KEYS.profile, p),
      }),
  );

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  const [context, setContextState] = useState<ContextMemory>(DEFAULT_CONTEXT);
  const [contextSource, setContextSource] = useState<"seed" | "local">("seed");
  const [contextWarning, setContextWarning] = useState<string | null>(null);
  const [sessionTopic, setSessionTopic] = useState<string>("");
  const [muted, setMutedState] = useState(false);
  const [micPhase, setMicPhase] = useState<MicStatus["phase"]>("stopped");
  const [micError, setMicError] = useState<string | null>(null);
  const [micMargin, setMicMarginState] = useState(12);
  const [blinkStatus, setBlinkStatus] = useState<BlinkStatus>({ phase: "stopped", score: 0 });
  const [resolverInfo, setResolverInfo] = useState<ResolverInfo | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // ---- one-time browser setup (after hydration, so SSR markup matches)
  useEffect(() => {
    const local = browserStorage("local");
    const session = browserStorage("session");
    const stored = loadStoredContext(local);
    bridge.setContext(stored.context);

    let topic = session?.getItem(STORAGE_KEYS.topic) ?? "";
    if (!TOPIC_RE.test(topic)) {
      topic = generateSessionTopic();
      try {
        session?.setItem(STORAGE_KEYS.topic, topic);
      } catch {
        // sessionStorage unavailable: topic lives for this page load only.
      }
    }
    bridge.setTopic(topic);

    const profile = readJson<TimingProfile>(local, STORAGE_KEYS.profile);
    if (profile && isValidProfile(profile)) controller.restoreProfile(profile);
    const audit = readJson<AuditEntry[]>(local, STORAGE_KEYS.audit);
    if (Array.isArray(audit)) controller.hydrateAudit(audit);

    const isMuted = local?.getItem(STORAGE_KEYS.muted) === "1";
    bridge.createAudio(isMuted);
    let disposed = false;
    queueMicrotask(() => {
      if (disposed) return;
      setContextState(stored.context);
      setContextSource(stored.source);
      setContextWarning(stored.errors ? `Saved Context Memory was invalid and has been ignored: ${stored.errors[0]}` : null);
      setSessionTopic(topic);
      setMutedState(isMuted);
      setHydrated(true);
    });

    fetch("/api/health")
      .then((r) => (r.ok ? (r.json() as Promise<ResolverInfo>) : null))
      .then((info) => info && !disposed && setResolverInfo(info))
      .catch(() => !disposed && setResolverInfo({ resolver: "local", dryRun: false }));

    return () => {
      disposed = true;
      bridge.dispose();
    };
  }, [bridge, controller]);

  // ---- Spacebar switch
  useEffect(() => attachKeyboardSwitch(window, (type, t) => controller.edge("keyboard", type, t)), [controller]);

  // ---- engine clock
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      controller.tick(performance.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // rAF pauses in hidden tabs; a slow interval keeps gaps committing anyway.
    const backup = setInterval(() => controller.tick(performance.now()), 100);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(backup);
    };
  }, [controller]);

  // ---- shorthand codes always come from Context Memory
  useEffect(() => {
    controller.setShorthandCodes(context.shortcuts.map((s) => s.code));
  }, [controller, context]);

  // ---- persist the audit feed
  useEffect(() => {
    if (hydrated) writeJson(browserStorage("local"), STORAGE_KEYS.audit, snapshot.audit);
  }, [hydrated, snapshot.audit]);

  // ---- release switches on unmount
  useEffect(
    () => () => {
      micRef.current?.stop();
      blinkRef.current?.stop();
    },
    [],
  );

  // ---------------------------------------------------------------- actions

  const setMuted = useCallback((value: boolean) => {
    bridge.setMuted(value);
    setMutedState(value);
    writeJson(browserStorage("local"), STORAGE_KEYS.muted, value ? 1 : null);
  }, [bridge]);

  const saveContext = useCallback((next: unknown): string[] | null => {
    const result = validateContext(next);
    if (!result.ok) return result.errors;
    bridge.setContext(result.context);
    setContextState(result.context);
    setContextSource("local");
    setContextWarning(null);
    writeJson(browserStorage("local"), CONTEXT_STORAGE_KEY, result.context);
    return null;
  }, [bridge]);

  const resetContext = useCallback(() => {
    bridge.setContext(DEFAULT_CONTEXT);
    setContextState(DEFAULT_CONTEXT);
    setContextSource("seed");
    setContextWarning(null);
    writeJson(browserStorage("local"), CONTEXT_STORAGE_KEY, null);
  }, [bridge]);

  const setMode = useCallback((mode: DecoderMode) => controller.setMode(mode), [controller]);
  const recalibrate = useCallback(() => controller.startCalibration(), [controller]);

  /** Replays jittered tremor timings (with bounces) for S R, including fresh calibration. */
  const simulateTremor = useCallback(() => {
    controller.setMode("shorthand");
    const code = bridge.getContext().shortcuts.find((s) => s.code === "SR")?.code ?? bridge.getContext().shortcuts[0]?.code;
    if (!code) return;
    // A fixed seed makes the one-click judge demo repeatable while retaining realistic jitter.
    const seq = generateTremorTaps(code, { seed: 1844, bounceProbability: 0.3 });
    controller.replay(seq.presses, { recalibrate: true });
  }, [bridge, controller]);

  /** Replays a shortcut cleanly at the user's own calibrated speed. */
  const playPreset = useCallback(
    (code: string) => {
      controller.setMode("shorthand");
      const p = controller.getSnapshot().profile;
      const seq = p
        ? generateTremorTaps(code, {
            dotMs: p.dotMs,
            dashMs: p.dashMs,
            jitter: 0.04,
            bounceProbability: 0,
            includeCalibration: false,
            intraGapMs: p.intraGapMs,
            letterGapMs: Math.round(p.letterGapMs * 1.4),
          })
        : generateTremorTaps(code, { dotMs: 140, dashMs: 430, jitter: 0.04, bounceProbability: 0 });
      controller.replay(seq.presses, { recalibrate: !p });
    },
    [controller],
  );

  const toggleMic = useCallback(
    async (on: boolean) => {
      setMicError(null);
      if (!on) {
        micRef.current?.stop();
        micRef.current = null;
        bridge.setSuppressed(false);
        return;
      }
      if (micRef.current) return;
      const mic = new MicSwitch(
        (type, t) => controller.edge("mic", type, t),
        (status) => {
          micStatusRef.current = status;
          setMicPhase((prev) => (prev === status.phase ? prev : status.phase));
        },
        micMargin,
      );
      micRef.current = mic;
      // Our own clicks and chimes would re-trigger the mic.
      bridge.setSuppressed(true);
      try {
        await mic.start();
      } catch (err) {
        micRef.current = null;
        bridge.setSuppressed(false);
        setMicError(err instanceof Error ? err.message : "Microphone unavailable");
      }
    },
    [bridge, controller, micMargin],
  );

  const recalibrateMic = useCallback(() => micRef.current?.recalibrate(), []);
  const setMicMargin = useCallback((db: number) => {
    setMicMarginState(db);
    micRef.current?.setMargin(db);
  }, []);
  const getMicStatus = useCallback(() => micStatusRef.current, []);

  const toggleBlink = useCallback(
    async (on: boolean, video: HTMLVideoElement | null) => {
      if (!on) {
        blinkRef.current?.stop();
        blinkRef.current = null;
        return;
      }
      if (blinkRef.current || !video) return;
      // Lazy: MediaPipe and the face model are only fetched now.
      const { BlinkSwitch: Blink } = await import("@/lib/switches/blinkSwitch");
      const blink = new Blink(video, (type, t) => controller.edge("blink", type, t), setBlinkStatus);
      blinkRef.current = blink;
      try {
        await blink.start();
      } catch {
        blinkRef.current = null;
      }
    },
    [controller],
  );

  return {
    controller,
    snapshot,
    context,
    contextSource,
    contextWarning,
    sessionTopic,
    effectiveTopic: context.endpoints.push.topic || sessionTopic,
    muted,
    setMuted,
    saveContext,
    resetContext,
    setMode,
    recalibrate,
    simulateTremor,
    playPreset,
    mic: { phase: micPhase, error: micError, margin: micMargin, toggle: toggleMic, recalibrate: recalibrateMic, setMargin: setMicMargin, getStatus: getMicStatus },
    blink: { status: blinkStatus, toggle: toggleBlink },
    resolverInfo,
    hydrated,
  };
}

export type CockpitApi = ReturnType<typeof useCockpit>;

async function resolveSubmission(sub: Submission, context: ContextMemory, sessionTopic: string): Promise<ResolveResponse> {
  const req: ResolveRequest = {
    input: { mode: sub.mode, text: sub.text, morse: sub.morse, taps: sub.taps },
    context,
    clock: localClock(),
    sessionTopic,
  };
  try {
    const res = await fetch("/api/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
    });
    if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as ResolveResponse;
  } catch {
    // Server unreachable: the same deterministic resolver runs in the browser.
    const local = resolveLocally(req);
    if (!local.ok) return local;
    return { ok: true, intent: { ...local.intent, resolverNote: "Resolve API unreachable; resolved in the browser." } };
  }
}
