import { describe, expect, it } from "vitest";
import { DEFAULT_CONTEXT, collectMemoryIds, type ContextMemory } from "@/lib/agent/context";
import { resolveLocally } from "@/lib/agent/localResolver";
import type { ResolveRequest } from "@/lib/agent/types";

function request(code: string, context: ContextMemory = structuredClone(DEFAULT_CONTEXT)): ResolveRequest {
  return {
    input: { mode: "shorthand", text: code, morse: "", taps: code === "SOS" ? 9 : 6 },
    context,
    clock: { date: "2026-10-30", time: "08:05" },
    sessionTopic: "ghostwire-test1234",
  };
}

describe("deterministic local resolver", () => {
  it.each([
    ["SR", "RESCHEDULE"],
    ["MD", "MED_CHECKIN"],
    ["SOS", "SOS_ALERT"],
    ["WT", "ROOM_COMFORT"],
  ] as const)("resolves %s without an API key", (code, action) => {
    const req = request(code);
    const result = resolveLocally(req, { id: `intent-${code.toLowerCase()}`, resolvedAt: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.intent.actionType).toBe(action);
    expect(result.intent.resolver).toBe("local");
    expect(result.intent.plan.ntfy.topic).toBe(req.sessionTopic);
    const ids = collectMemoryIds(req.context);
    expect(result.intent.citations.length).toBeGreaterThan(1);
    expect(result.intent.citations.every((c) => ids.has(c.id))).toBe(true);
    expect(result.intent.efficiency.summary).toMatch(/^\d+ taps → \d+-word/);
  });

  it("grounds SR in Sarah's event, dentist conflict and an .ics update", () => {
    const result = resolveLocally(request("SR"), { id: "intent-sr", resolvedAt: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.intent.recipient).toEqual({ contactId: "contact-sarah", name: "Sarah Chen" });
    expect(result.intent.message).toContain("Dental cleaning with Dr. Patel".toLowerCase().slice(0, 7));
    expect(result.intent.citations.map((c) => c.id)).toEqual(
      expect.arrayContaining(["contact-sarah", "event-sarah-coffee", "event-dentist", "event-physio"]),
    );
    // Nov 1 is skipped because the seeded physical therapy event occupies 15:00.
    expect(result.intent.plan.ics).toMatchObject({ uid: "event-sarah-coffee@ghostwire", date: "2026-11-02", start: "15:00" });
  });

  it("uses priority 5 for SOS and only Context Memory contact/address facts", () => {
    const result = resolveLocally(request("SOS"), { id: "intent-sos", resolvedAt: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.intent.plan.ntfy.priority).toBe(5);
    expect(result.intent.recipient?.contactId).toBe("contact-maria");
    expect(result.intent.message).toContain(DEFAULT_CONTEXT.home.address);
    expect(result.intent.message).toContain(DEFAULT_CONTEXT.medicalNotes.text);
  });

  it("never guesses an unknown shorthand", () => {
    const result = resolveLocally(request("ZZ"));
    expect(result).toMatchObject({ ok: false, reason: "NO_MATCH" });
  });
});
