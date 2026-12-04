import { z } from "zod";
import { actionTypeSchema, contextSchema, type ActionType } from "./context";

export type { ActionType };

export const CITATION_KINDS = [
  "user",
  "contact",
  "medication",
  "event",
  "endpoint",
  "room",
  "place",
  "note",
  "preference",
  "shortcut",
] as const;

export const citationSchema = z.object({
  id: z.string().max(64),
  kind: z.enum(CITATION_KINDS),
  label: z.string().max(160),
  snippet: z.string().max(400),
});
export type Citation = z.infer<typeof citationSchema>;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const icsEventSchema = z.object({
  uid: z.string().max(120),
  sequence: z.number().int().min(0).max(1000),
  title: z.string().max(160),
  /** Local calendar date and time (floating time: shown in the viewer's own zone). */
  date,
  start: hhmm,
  durationMin: z.number().int().min(5).max(1440),
  location: z.string().max(200),
  description: z.string().max(1000),
});
export type IcsEventSpec = z.infer<typeof icsEventSchema>;

export const ntfyPlanSchema = z.object({
  endpointId: z.string().max(64),
  topic: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  title: z.string().max(200),
  message: z.string().max(2000),
  priority: z.number().int().min(1).max(5),
  tags: z.array(z.string().regex(/^[a-z0-9_+-]{1,40}$/)).max(5),
});
export type NtfyPlan = z.infer<typeof ntfyPlanSchema>;

export const webhookPlanSchema = z.object({
  endpointId: z.string().max(64),
  url: z.url({ protocol: /^https$/ }).max(500),
  payload: z.record(z.string(), z.unknown()),
});
export type WebhookPlan = z.infer<typeof webhookPlanSchema>;

export const medLogSchema = z.object({
  medicationIds: z.array(z.string().max(64)).max(10),
  slot: hhmm,
  takenAt: hhmm,
  date,
});
export type MedLogPlan = z.infer<typeof medLogSchema>;

export const dispatchPlanSchema = z.object({
  ntfy: ntfyPlanSchema,
  ics: icsEventSchema.nullable(),
  webhook: webhookPlanSchema.nullable(),
  medLog: medLogSchema.nullable(),
});
export type DispatchPlan = z.infer<typeof dispatchPlanSchema>;

export const efficiencySchema = z.object({
  taps: z.number().int().min(0),
  words: z.number().int().min(0),
  outputs: z.array(z.string().max(60)).max(6),
  summary: z.string().max(200),
});
export type TapEfficiency = z.infer<typeof efficiencySchema>;

export const RESOLVER_KINDS = ["local", "openai", "anthropic"] as const;

export const resolvedIntentSchema = z.object({
  id: z.string().max(64),
  resolvedAt: z.number(),
  actionType: actionTypeSchema,
  title: z.string().max(160),
  message: z.string().max(2000),
  recipient: z.object({ contactId: z.string().max(64), name: z.string().max(80) }).nullable(),
  citations: z.array(citationSchema).max(20),
  plan: dispatchPlanSchema,
  efficiency: efficiencySchema,
  resolver: z.enum(RESOLVER_KINDS),
  resolverNote: z.string().max(300).nullable(),
  input: z.object({
    mode: z.enum(["shorthand", "full"]),
    text: z.string().max(200),
    morse: z.string().max(1200),
    taps: z.number().int().min(0).max(2000),
  }),
});
export type ResolvedIntent = z.infer<typeof resolvedIntentSchema>;

export const clockSchema = z.object({ date, time: hhmm });
export type LocalClock = z.infer<typeof clockSchema>;

export const resolveRequestSchema = z.object({
  input: z.object({
    mode: z.enum(["shorthand", "full"]),
    text: z.string().trim().min(1).max(200),
    morse: z.string().max(1200),
    taps: z.number().int().min(0).max(2000),
  }),
  context: contextSchema,
  /** The browser's local date and time: resolution never depends on the server's time zone. */
  clock: clockSchema,
  sessionTopic: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
});
export type ResolveRequest = z.infer<typeof resolveRequestSchema>;

export type ResolveResponse =
  | { ok: true; intent: ResolvedIntent }
  | { ok: false; reason: "NO_MATCH" | "INVALID_REQUEST" | "INVALID_CONTEXT"; message: string; details?: string[] };
