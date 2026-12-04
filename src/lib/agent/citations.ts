import type { CalendarEvent, Contact, ContextMemory, Medication, Shortcut } from "./context";
import type { Citation } from "./types";
import { addDays, format12h, formatDay } from "./time";

export function citeContact(c: Contact): Citation {
  const priority = c.emergencyPriority ? ` · emergency #${c.emergencyPriority}` : "";
  return { id: c.id, kind: "contact", label: c.name, snippet: `${c.relationship} · ${c.phone}${priority}` };
}

export function citeMedication(m: Medication): Citation {
  return {
    id: m.id,
    kind: "medication",
    label: `${m.name} ${m.dose}`,
    snippet: `Schedule ${m.schedule.join(", ") || "as needed"}. ${m.instructions}`.trim(),
  };
}

export function citeEvent(e: CalendarEvent, today: string): Citation {
  const date = addDays(today, e.dayOffset);
  return {
    id: e.id,
    kind: "event",
    label: e.title,
    snippet: `${formatDay(date)} ${format12h(e.start)} · ${e.durationMin} min · ${e.location}`,
  };
}

export function citeShortcut(s: Shortcut): Citation {
  return { id: s.id, kind: "shortcut", label: `Shorthand ${s.code.split("").join(" ")}`, snippet: s.label };
}

/** Look up any memory record by ID. Returns null for IDs not in Context Memory. */
export function citeById(ctx: ContextMemory, id: string, today: string): Citation | null {
  if (id === ctx.user.id) return { id, kind: "user", label: ctx.user.name, snippet: ctx.user.notes };
  const contact = ctx.contacts.find((c) => c.id === id);
  if (contact) return citeContact(contact);
  const med = ctx.medications.find((m) => m.id === id);
  if (med) return citeMedication(med);
  const event = ctx.events.find((e) => e.id === id);
  if (event) return citeEvent(event, today);
  const shortcut = ctx.shortcuts.find((s) => s.id === id);
  if (shortcut) return citeShortcut(shortcut);
  const pref = ctx.preferences.find((p) => p.id === id);
  if (pref) return { id, kind: "preference", label: "Preference", snippet: pref.text };
  if (id === ctx.endpoints.push.id) {
    return {
      id,
      kind: "endpoint",
      label: "ntfy.sh push",
      snippet: ctx.endpoints.push.topic ? `Topic ${ctx.endpoints.push.topic}` : "Random per-session topic",
    };
  }
  if (id === ctx.endpoints.webhook.id) {
    return {
      id,
      kind: "endpoint",
      label: "Custom webhook",
      snippet: ctx.endpoints.webhook.url || "Not configured",
    };
  }
  if (id === ctx.room.id) {
    return {
      id,
      kind: "room",
      label: ctx.room.name,
      snippet: `Comfort ${ctx.room.comfortTempC} °C · fan ${ctx.room.fan}`,
    };
  }
  if (id === ctx.home.id) return { id, kind: "place", label: ctx.home.label, snippet: ctx.home.address };
  if (id === ctx.medicalNotes.id) return { id, kind: "note", label: "Medical notes", snippet: ctx.medicalNotes.text };
  return null;
}

/** Deduplicate citations by ID, keeping first occurrence order. */
export function uniqueCitations(list: (Citation | null | undefined)[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const c of list) {
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}
