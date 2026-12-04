import { z } from "zod";
import seed from "@/data/context.json";

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "IDs are lowercase letters, digits and dashes");
const text = (max: number) => z.string().trim().max(max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24h HH:MM");

export const ACTION_TYPES = ["RESCHEDULE", "MED_CHECKIN", "SOS_ALERT", "ROOM_COMFORT", "FREE_MESSAGE"] as const;
export const actionTypeSchema = z.enum(ACTION_TYPES);
export type ActionType = z.infer<typeof actionTypeSchema>;

export const contactSchema = z.object({
  id,
  name: text(80).min(1),
  relationship: text(120),
  role: z.enum(["caregiver", "friend", "clinician", "family", "other"]),
  phone: text(40),
  emergencyPriority: z.number().int().min(1).max(9).nullable(),
});

export const medicationSchema = z.object({
  id,
  name: text(80).min(1),
  dose: text(80),
  schedule: z.array(time).max(8),
  instructions: text(240),
  notifyContactId: id.nullable(),
});

export const eventSchema = z.object({
  id,
  title: text(120).min(1),
  /** Days from today (0 = today). Relative so the seeded demo never goes stale. */
  dayOffset: z.number().int().min(-30).max(365),
  start: time,
  durationMin: z.number().int().min(5).max(24 * 60),
  location: text(160),
  contactId: id.nullable(),
});

const ntfyTopic = z.string().regex(/^[A-Za-z0-9_-]{0,64}$/, "Topics use letters, digits, - and _");

export const shortcutSchema = z.object({
  id,
  code: z.string().regex(/^[A-Z0-9]{1,4}$/, "1-4 uppercase letters or digits"),
  action: actionTypeSchema,
  label: text(120),
  contactId: id.optional(),
  eventId: id.optional(),
  conflictEventId: id.optional(),
  medicationIds: z.array(id).max(10).optional(),
  slot: time.optional(),
  roomId: id.optional(),
});

export const contextSchema = z.object({
  version: z.literal(1),
  user: z.object({ id, name: text(80).min(1), preferredName: text(40).min(1), notes: text(400) }),
  contacts: z.array(contactSchema).max(50),
  medications: z.array(medicationSchema).max(30),
  events: z.array(eventSchema).max(100),
  endpoints: z.object({
    push: z.object({ id, provider: z.literal("ntfy"), topic: ntfyTopic, note: text(240) }),
    webhook: z.object({
      id,
      url: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]),
      note: text(240),
    }),
  }),
  room: z.object({
    id,
    name: text(60).min(1),
    comfortTempC: z.number().min(10).max(32),
    fan: z.enum(["off", "low", "medium", "high"]),
    webhookEndpointId: id,
  }),
  home: z.object({ id, label: text(60), address: text(200) }),
  medicalNotes: z.object({ id, text: text(600) }),
  preferences: z.array(z.object({ id, text: text(300) })).max(20),
  shortcuts: z.array(shortcutSchema).max(20),
});

export type ContextMemory = z.infer<typeof contextSchema>;
export type Contact = z.infer<typeof contactSchema>;
export type Medication = z.infer<typeof medicationSchema>;
export type CalendarEvent = z.infer<typeof eventSchema>;
export type Shortcut = z.infer<typeof shortcutSchema>;

/** The seeded context from src/data/context.json, validated at import time. */
export const DEFAULT_CONTEXT: ContextMemory = contextSchema.parse(seed);

export const CONTEXT_STORAGE_KEY = "ghostwire.context.v1";

export type ContextValidation = { ok: true; context: ContextMemory } | { ok: false; errors: string[] };

export function validateContext(value: unknown): ContextValidation {
  const parsed = contextSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  const errors = checkReferences(parsed.data);
  return errors.length ? { ok: false, errors } : { ok: true, context: parsed.data };
}

/** Every ID referenced by a record must exist: no dangling memory. */
export function checkReferences(ctx: ContextMemory): string[] {
  const errors: string[] = [];
  const ids = collectMemoryIds(ctx);
  const seen = new Set<string>();
  for (const recordId of allRecordIds(ctx)) {
    if (seen.has(recordId)) errors.push(`Duplicate memory ID "${recordId}"`);
    seen.add(recordId);
  }
  const contactIds = new Set(ctx.contacts.map((c) => c.id));
  const eventIds = new Set(ctx.events.map((e) => e.id));
  const medIds = new Set(ctx.medications.map((m) => m.id));
  const codes = new Set<string>();
  for (const m of ctx.medications) {
    if (m.notifyContactId && !contactIds.has(m.notifyContactId))
      errors.push(`medications.${m.id}.notifyContactId "${m.notifyContactId}" is not a contact`);
  }
  for (const e of ctx.events) {
    if (e.contactId && !contactIds.has(e.contactId))
      errors.push(`events.${e.id}.contactId "${e.contactId}" is not a contact`);
  }
  if (!ids.has(ctx.room.webhookEndpointId)) errors.push(`room.webhookEndpointId "${ctx.room.webhookEndpointId}" is unknown`);
  for (const s of ctx.shortcuts) {
    if (codes.has(s.code)) errors.push(`Shortcut code "${s.code}" is used twice`);
    codes.add(s.code);
    if (s.contactId && !contactIds.has(s.contactId)) errors.push(`shortcuts.${s.id}.contactId "${s.contactId}" is not a contact`);
    if (s.eventId && !eventIds.has(s.eventId)) errors.push(`shortcuts.${s.id}.eventId "${s.eventId}" is not an event`);
    if (s.conflictEventId && !eventIds.has(s.conflictEventId))
      errors.push(`shortcuts.${s.id}.conflictEventId "${s.conflictEventId}" is not an event`);
    for (const mid of s.medicationIds ?? []) {
      if (!medIds.has(mid)) errors.push(`shortcuts.${s.id}.medicationIds "${mid}" is not a medication`);
    }
    if (s.roomId && s.roomId !== ctx.room.id) errors.push(`shortcuts.${s.id}.roomId "${s.roomId}" is not the room`);
  }
  return errors;
}

function allRecordIds(ctx: ContextMemory): string[] {
  return [
    ctx.user.id,
    ...ctx.contacts.map((c) => c.id),
    ...ctx.medications.map((m) => m.id),
    ...ctx.events.map((e) => e.id),
    ctx.endpoints.push.id,
    ctx.endpoints.webhook.id,
    ctx.room.id,
    ctx.home.id,
    ctx.medicalNotes.id,
    ...ctx.preferences.map((p) => p.id),
    ...ctx.shortcuts.map((s) => s.id),
  ];
}

export function collectMemoryIds(ctx: ContextMemory): Set<string> {
  return new Set(allRecordIds(ctx));
}

/** Load the user's edited context from localStorage, falling back to the seed. Browser only. */
export function loadStoredContext(storage: Pick<Storage, "getItem"> | undefined): {
  context: ContextMemory;
  source: "seed" | "local";
  errors?: string[];
} {
  const raw = storage?.getItem(CONTEXT_STORAGE_KEY);
  if (!raw) return { context: DEFAULT_CONTEXT, source: "seed" };
  try {
    const result = validateContext(JSON.parse(raw));
    if (result.ok) return { context: result.context, source: "local" };
    return { context: DEFAULT_CONTEXT, source: "seed", errors: result.errors };
  } catch {
    return { context: DEFAULT_CONTEXT, source: "seed", errors: ["Saved context is not valid JSON"] };
  }
}
