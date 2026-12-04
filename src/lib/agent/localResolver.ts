import type { ActionType, CalendarEvent, Contact, ContextMemory, Medication, Shortcut } from "./context";
import { citeById, citeContact, citeEvent, citeMedication, citeShortcut, uniqueCitations } from "./citations";
import { buildEfficiency } from "./efficiency";
import { addDays, format12h, formatDay, partOfDay, rangesOverlap, toMinutes } from "./time";
import type {
  Citation,
  DispatchPlan,
  IcsEventSpec,
  MedLogPlan,
  NtfyPlan,
  ResolveRequest,
  ResolveResponse,
  ResolvedIntent,
  WebhookPlan,
} from "./types";

/**
 * Deterministic, key-free intent resolver. Every name, time, dose and endpoint in its
 * output is read from Context Memory, and every record it reads is cited.
 */

export interface ResolutionTarget {
  action: ActionType;
  shortcut: Shortcut | null;
  /** Explicit recipient (e.g. a contact named in Full Morse text). */
  contactId: string | null;
}

export interface IntentMeta {
  id: string;
  resolvedAt: number;
}

type Draft = Pick<ResolvedIntent, "actionType" | "title" | "message" | "recipient" | "citations"> & {
  plan: Omit<DispatchPlan, "webhook"> & { webhookPayload: Record<string, unknown> | null };
  outputs: string[];
  note: string | null;
};

type BuildResult = { ok: true; draft: Draft } | { ok: false; message: string };

const SIGN_OFF = (ctx: ContextMemory) => ctx.user.preferredName;

function firstName(c: Contact): string {
  return c.name.replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, "").split(/\s+/)[0] ?? c.name;
}

function lcFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function asciiHeader(s: string): string {
  // ntfy reads Title from an HTTP header, which must be ASCII.
  return s.replace(/[^\x20-\x7E]/g, "").slice(0, 200);
}

function primaryEmergencyContacts(ctx: ContextMemory): Contact[] {
  const ranked = ctx.contacts
    .filter((c) => c.emergencyPriority !== null)
    .sort((a, b) => (a.emergencyPriority ?? 99) - (b.emergencyPriority ?? 99));
  return ranked.length ? ranked : ctx.contacts.filter((c) => c.role === "caregiver");
}

function contactById(ctx: ContextMemory, id: string | null | undefined): Contact | null {
  return (id && ctx.contacts.find((c) => c.id === id)) || null;
}

function pushPlan(req: ResolveRequest, p: Omit<NtfyPlan, "endpointId" | "topic">): NtfyPlan {
  const { push } = req.context.endpoints;
  return { ...p, title: asciiHeader(p.title), endpointId: push.id, topic: push.topic || req.sessionTopic };
}

// ---------------------------------------------------------------------------
// Target selection
// ---------------------------------------------------------------------------

const KEYWORDS: { action: ActionType; words: RegExp }[] = [
  { action: "SOS_ALERT", words: /\b(SOS|HELP|EMERGENCY|URGENT|911|FALL|FELL|PAIN)\b/ },
  { action: "MED_CHECKIN", words: /\b(MED|MEDS|MEDICINE|MEDICATION|PILL|PILLS|DOSE|TOOK)\b/ },
  { action: "ROOM_COMFORT", words: /\b(HOT|COLD|WARM|COOL|TEMP|HEAT|FAN|ROOM|CHILLY)\b/ },
  { action: "RESCHEDULE", words: /\b(RESCHEDULE|MOVE|POSTPONE|CANT MAKE|LATE)\b/ },
];

export function selectTarget(req: ResolveRequest): ResolutionTarget | null {
  const ctx = req.context;
  const text = req.input.text.toUpperCase().trim();

  if (req.input.mode === "shorthand") {
    const code = text.replace(/[^A-Z0-9]/g, "");
    const shortcut = ctx.shortcuts.find((s) => s.code === code);
    return shortcut ? { action: shortcut.action, shortcut, contactId: shortcut.contactId ?? null } : null;
  }

  const named = ctx.contacts.find((c) => new RegExp(`\\b${firstName(c).toUpperCase()}\\b`).test(text)) ?? null;
  const hit = KEYWORDS.find((k) => k.words.test(text));
  const action: ActionType = hit?.action ?? "FREE_MESSAGE";
  const shortcut = action === "FREE_MESSAGE" ? null : (ctx.shortcuts.find((s) => s.action === action) ?? null);
  return { action, shortcut, contactId: named?.id ?? shortcut?.contactId ?? null };
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

function buildReschedule(req: ResolveRequest, t: ResolutionTarget): BuildResult {
  const ctx = req.context;
  const today = req.clock.date;
  let event: CalendarEvent | null = (t.shortcut?.eventId && ctx.events.find((e) => e.id === t.shortcut!.eventId)) || null;
  if (!event && t.contactId) {
    event =
      ctx.events
        .filter((e) => e.contactId === t.contactId && e.dayOffset >= 0)
        .sort((a, b) => a.dayOffset - b.dayOffset || toMinutes(a.start) - toMinutes(b.start))[0] ?? null;
  }
  if (!event) return { ok: false, message: "No calendar event in Context Memory to reschedule." };
  const contact = contactById(ctx, t.contactId ?? event.contactId);
  if (!contact) return { ok: false, message: `Event "${event.title}" has no contact in Context Memory.` };

  const start = toMinutes(event.start);
  const others = ctx.events.filter((e) => e.id !== event.id);
  const conflict =
    (t.shortcut?.conflictEventId && ctx.events.find((e) => e.id === t.shortcut!.conflictEventId)) ||
    others.find((e) => e.dayOffset === event.dayOffset && rangesOverlap(start, event.durationMin, toMinutes(e.start), e.durationMin)) ||
    null;

  // Preference: same time of day, next day with no conflict.
  const skipped: CalendarEvent[] = [];
  let newOffset: number | null = null;
  for (let d = 1; d <= 14 && newOffset === null; d++) {
    const offset = event.dayOffset + d;
    const clash = others.find(
      (e) => e.dayOffset === offset && rangesOverlap(start, event.durationMin, toMinutes(e.start), e.durationMin),
    );
    if (clash) skipped.push(clash);
    else newOffset = offset;
  }
  if (newOffset === null) return { ok: false, message: "No free slot in the next 14 days." };

  const oldDate = addDays(today, event.dayOffset);
  const newDate = addDays(today, newOffset);
  const name = firstName(contact);
  const what = lcFirst(event.title.replace(new RegExp(`\\s+with\\s+${name}\\b.*$`, "i"), ""));
  const when = `${formatDay(newDate)} at ${format12h(event.start)}`;
  const reason = conflict
    ? `my ${lcFirst(conflict.title)} on ${formatDay(addDays(today, conflict.dayOffset))} at ${format12h(conflict.start)} overlaps our ${what} at ${format12h(event.start)}`
    : `something has come up and I can't make our ${what} on ${formatDay(oldDate)} at ${format12h(event.start)}`;
  const message =
    `Hi ${name}, I'm so sorry to do this, but ${reason}. ` +
    `Could we move it to ${when} instead? I've attached an updated calendar invite. ` +
    `Thank you for understanding, and I'm really looking forward to seeing you. Warmly, ${SIGN_OFF(ctx)}`;

  const ics: IcsEventSpec = {
    uid: `${event.id}@ghostwire`,
    sequence: 1,
    title: event.title,
    date: newDate,
    start: event.start,
    durationMin: event.durationMin,
    location: event.location,
    description: `Rescheduled from ${formatDay(oldDate)} ${format12h(event.start)} via GhostWire. ${message}`,
  };

  const citations = uniqueCitations([
    t.shortcut && citeShortcut(t.shortcut),
    citeContact(contact),
    citeEvent(event, today),
    conflict && citeEvent(conflict, today),
    ...skipped.map((e) => citeEvent(e, today)),
    citeById(ctx, "pref-reschedule", today),
    citeById(ctx, "pref-tone", today),
    citeById(ctx, ctx.endpoints.push.id, today),
  ]);

  return {
    ok: true,
    draft: {
      actionType: "RESCHEDULE",
      title: `Reschedule ${event.title} to ${when}`,
      message,
      recipient: { contactId: contact.id, name: contact.name },
      citations,
      outputs: ["push notification", ".ics update"],
      note: skipped.length ? `Skipped ${skipped.map((e) => e.title).join(", ")} (conflict).` : null,
      plan: {
        ntfy: pushPlan(req, {
          title: `Reschedule draft for ${contact.name}`,
          message: `To: ${contact.name} (${contact.phone})\n\n${message}`,
          priority: 3,
          tags: ["calendar"],
        }),
        ics,
        medLog: null,
        webhookPayload: {
          event: "ghostwire.reschedule",
          contactId: contact.id,
          eventId: event.id,
          from: { date: oldDate, start: event.start },
          to: { date: newDate, start: event.start },
        },
      },
    },
  };
}

function nearestSlot(meds: Medication[], now: string): string | null {
  const slots = [...new Set(meds.flatMap((m) => m.schedule))];
  if (!slots.length) return null;
  const n = toMinutes(now);
  return slots.sort((a, b) => Math.abs(toMinutes(a) - n) - Math.abs(toMinutes(b) - n))[0] ?? null;
}

function buildMedCheckin(req: ResolveRequest, t: ResolutionTarget): BuildResult {
  const ctx = req.context;
  const today = req.clock.date;
  const ids = t.shortcut?.medicationIds;
  let meds = ids ? ctx.medications.filter((m) => ids.includes(m.id)) : ctx.medications;
  const slot = t.shortcut?.slot ?? nearestSlot(meds, req.clock.time);
  if (!slot) return { ok: false, message: "No medication schedule in Context Memory." };
  meds = meds.filter((m) => m.schedule.includes(slot));
  if (!meds.length) return { ok: false, message: `No medication scheduled at ${slot} in Context Memory.` };

  const contact =
    contactById(ctx, t.contactId) ?? contactById(ctx, meds[0]!.notifyContactId) ?? primaryEmergencyContacts(ctx)[0] ?? null;
  if (!contact) return { ok: false, message: "No caregiver contact in Context Memory." };

  const diff = toMinutes(req.clock.time) - toMinutes(slot);
  const timing =
    Math.abs(diff) <= 30 ? "right on schedule" : diff > 0 ? `${diff} min after the ${format12h(slot)} dose time` : `${-diff} min early`;
  const part = partOfDay(slot);
  const list = meds.map((m) => `${m.name} ${m.dose}`).join(" and ");
  const reminders = meds
    .filter((m) => m.instructions)
    .map((m) => `${m.name}: ${m.instructions}`)
    .join(" ");
  const message =
    `Hi ${firstName(contact)}, quick check-in: I just took my ${part} medication at ${format12h(req.clock.time)} ` +
    `(${timing}): ${list}. It's logged in GhostWire. ${reminders} ` +
    `I'm doing okay and don't need help right now. ${SIGN_OFF(ctx)}`;

  const medLog: MedLogPlan = { medicationIds: meds.map((m) => m.id), slot, takenAt: req.clock.time, date: today };
  return {
    ok: true,
    draft: {
      actionType: "MED_CHECKIN",
      title: `Log ${part} dose (${format12h(slot)}) + check-in to ${contact.name}`,
      message,
      recipient: { contactId: contact.id, name: contact.name },
      citations: uniqueCitations([
        t.shortcut && citeShortcut(t.shortcut),
        ...meds.map(citeMedication),
        citeContact(contact),
        citeById(ctx, ctx.endpoints.push.id, today),
      ]),
      outputs: ["dose log", "push notification"],
      note: null,
      plan: {
        ntfy: pushPlan(req, {
          title: `Medication check-in from ${ctx.user.preferredName}`,
          message,
          priority: 3,
          tags: ["pill", "white_check_mark"],
        }),
        ics: null,
        medLog,
        webhookPayload: { event: "ghostwire.med_checkin", contactId: contact.id, ...medLog },
      },
    },
  };
}

function buildSos(req: ResolveRequest, t: ResolutionTarget): BuildResult {
  const ctx = req.context;
  const today = req.clock.date;
  const ranked = primaryEmergencyContacts(ctx);
  const primary = ranked[0];
  if (!primary) return { ok: false, message: "No emergency contact in Context Memory." };
  const backup = ranked[1] ?? null;

  const message =
    `URGENT from ${ctx.user.name}: I need help right now. I sent SOS with my single switch and may not be able to speak. ` +
    `Location: ${ctx.home.address}. Medical notes: ${ctx.medicalNotes.text} ` +
    `Please come or call me immediately.` +
    (backup ? ` If you cannot reach me, contact ${backup.name} (${backup.phone}).` : "");

  return {
    ok: true,
    draft: {
      actionType: "SOS_ALERT",
      title: `URGENT alert to ${primary.name}`,
      message,
      recipient: { contactId: primary.id, name: primary.name },
      citations: uniqueCitations([
        t.shortcut && citeShortcut(t.shortcut),
        citeContact(primary),
        backup && citeContact(backup),
        citeById(ctx, ctx.home.id, today),
        citeById(ctx, ctx.medicalNotes.id, today),
        citeById(ctx, ctx.user.id, today),
        citeById(ctx, ctx.endpoints.push.id, today),
      ]),
      outputs: ["urgent push alert"],
      note: null,
      plan: {
        ntfy: pushPlan(req, {
          title: `SOS: ${ctx.user.name} needs help now`,
          message: `To: ${primary.name} (${primary.phone})\n\n${message}`,
          priority: 5,
          tags: ["rotating_light", "sos"],
        }),
        ics: null,
        medLog: null,
        webhookPayload: { event: "ghostwire.sos", contactId: primary.id, backupContactId: backup?.id ?? null },
      },
    },
  };
}

function buildRoomComfort(req: ResolveRequest, t: ResolutionTarget): BuildResult {
  const ctx = req.context;
  const today = req.clock.date;
  const room = ctx.room;
  const hasWebhook = Boolean(ctx.endpoints.webhook.url);
  const message =
    `${ctx.user.preferredName} asked to set the ${room.name} to ${room.comfortTempC} °C with the fan on ${room.fan}, ` +
    `using the saved comfort setting. ` +
    (hasWebhook ? "The smart-room webhook has been sent." : "No smart-room webhook is configured, so please adjust it by hand.");
  return {
    ok: true,
    draft: {
      actionType: "ROOM_COMFORT",
      title: `Set ${room.name} to ${room.comfortTempC} °C, fan ${room.fan}`,
      message,
      recipient: null,
      citations: uniqueCitations([
        t.shortcut && citeShortcut(t.shortcut),
        citeById(ctx, room.id, today),
        citeById(ctx, ctx.endpoints.webhook.id, today),
        citeById(ctx, ctx.endpoints.push.id, today),
      ]),
      outputs: hasWebhook ? ["smart-room webhook", "push notification"] : ["push notification"],
      note: hasWebhook ? null : "No webhook URL in Context Memory: sending the push notification only.",
      plan: {
        ntfy: pushPlan(req, {
          title: `Room comfort: ${room.name} to ${room.comfortTempC} C`,
          message,
          priority: 2,
          tags: ["thermometer"],
        }),
        ics: null,
        medLog: null,
        webhookPayload: {
          event: "ghostwire.room_comfort",
          roomId: room.id,
          room: room.name,
          targetTempC: room.comfortTempC,
          fan: room.fan,
        },
      },
    },
  };
}

function buildFreeMessage(req: ResolveRequest, t: ResolutionTarget): BuildResult {
  const ctx = req.context;
  const today = req.clock.date;
  const contact = contactById(ctx, t.contactId) ?? primaryEmergencyContacts(ctx)[0] ?? null;
  if (!contact) return { ok: false, message: "No contact in Context Memory to message." };
  const text = req.input.text.trim();
  const message = `Message from ${ctx.user.preferredName}, tapped in Morse: "${text}". Please reply or come by when you can.`;
  return {
    ok: true,
    draft: {
      actionType: "FREE_MESSAGE",
      title: `Message to ${contact.name}`,
      message,
      recipient: { contactId: contact.id, name: contact.name },
      citations: uniqueCitations([citeContact(contact), citeById(ctx, ctx.endpoints.push.id, today)]),
      outputs: ["push notification"],
      note: null,
      plan: {
        ntfy: pushPlan(req, {
          title: `Message from ${ctx.user.preferredName} to ${contact.name}`,
          message: `To: ${contact.name} (${contact.phone})\n\n${message}`,
          priority: 3,
          tags: ["speech_balloon"],
        }),
        ics: null,
        medLog: null,
        webhookPayload: { event: "ghostwire.message", contactId: contact.id, text },
      },
    },
  };
}

const BUILDERS: Record<ActionType, (req: ResolveRequest, t: ResolutionTarget) => BuildResult> = {
  RESCHEDULE: buildReschedule,
  MED_CHECKIN: buildMedCheckin,
  SOS_ALERT: buildSos,
  ROOM_COMFORT: buildRoomComfort,
  FREE_MESSAGE: buildFreeMessage,
};

/** Build a full intent for a chosen target. Exposed so the LLM path reuses the same grounding. */
export function buildIntent(req: ResolveRequest, target: ResolutionTarget, meta: IntentMeta): ResolveResponse {
  let result = BUILDERS[target.action](req, target);
  // A Full Morse request that cannot be grounded as a specific action still reaches someone.
  if (!result.ok && req.input.mode === "full" && target.action !== "FREE_MESSAGE") {
    result = buildFreeMessage(req, { ...target, action: "FREE_MESSAGE" });
  }
  if (!result.ok) return { ok: false, reason: "NO_MATCH", message: result.message };

  const d = result.draft;
  const ctx = req.context;
  const webhookUrl = ctx.endpoints.webhook.url;
  const webhook: WebhookPlan | null =
    webhookUrl && d.plan.webhookPayload
      ? {
          endpointId: ctx.endpoints.webhook.id,
          url: webhookUrl,
          payload: { ...d.plan.webhookPayload, intentId: meta.id, user: ctx.user.id, message: d.message },
        }
      : null;
  const outputs = webhook && !d.outputs.includes("smart-room webhook") ? [...d.outputs, "webhook"] : d.outputs;
  const citations: Citation[] = webhook
    ? uniqueCitations([...d.citations, citeById(ctx, ctx.endpoints.webhook.id, req.clock.date)])
    : d.citations;

  const intent: ResolvedIntent = {
    id: meta.id,
    resolvedAt: meta.resolvedAt,
    actionType: d.actionType,
    title: d.title,
    message: d.message,
    recipient: d.recipient,
    citations,
    plan: { ntfy: d.plan.ntfy, ics: d.plan.ics, medLog: d.plan.medLog, webhook },
    efficiency: buildEfficiency(req.input.taps, d.actionType, d.message, outputs),
    resolver: "local",
    resolverNote: d.note,
    input: { ...req.input },
  };
  return { ok: true, intent };
}

export function defaultMeta(): IntentMeta {
  return { id: `intent-${crypto.randomUUID().slice(0, 8)}`, resolvedAt: Date.now() };
}

export function resolveLocally(req: ResolveRequest, meta: IntentMeta = defaultMeta()): ResolveResponse {
  const target = selectTarget(req);
  if (!target) {
    const codes = req.context.shortcuts.map((s) => s.code.split("").join(" ")).join(", ");
    return {
      ok: false,
      reason: "NO_MATCH",
      message: `"${req.input.text}" is not a shorthand in Context Memory. Known codes: ${codes}.`,
    };
  }
  return buildIntent(req, target, meta);
}
