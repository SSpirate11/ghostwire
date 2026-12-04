import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONTEXT } from "@/lib/agent/context";
import { resolveWithLlm } from "@/lib/agent/llmResolver";
import type { ResolveRequest } from "@/lib/agent/types";

function request(): ResolveRequest {
  return {
    input: { mode: "full", text: "RESCHEDULE SARAH", morse: ".-. ...", taps: 12 },
    context: structuredClone(DEFAULT_CONTEXT),
    clock: { date: "2026-12-05", time: "08:05" },
    sessionTopic: "ghostwire-grounding",
  };
}

function mockOpenAi(output: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("LLM resolver grounding fallback", () => {
  it("rejects an invented recipient name and restores the deterministic plan", async () => {
    mockOpenAi({
      actionType: "ROOM_COMFORT",
      recipientContactId: null,
      title: "Room adjustment",
      message: "Hi Voldemort, please reschedule.",
      citedMemoryIds: [],
    });
    const result = await resolveWithLlm(request(), { id: "intent-name", resolvedAt: 1 }, { OPENAI_API_KEY: "test" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.intent).toMatchObject({ actionType: "RESCHEDULE", resolver: "local", recipient: { contactId: "contact-sarah" } });
    expect(result.intent.resolverNote).toContain('name "Voldemort" is not grounded');
    expect(result.intent.plan.ics).not.toBeNull();
  });

  it("rejects an ungrounded dose without retaining the LLM-selected dispatch plan", async () => {
    mockOpenAi({
      actionType: "ROOM_COMFORT",
      recipientContactId: null,
      title: "Room adjustment",
      message: "Hi Sarah, please take 999 mg.",
      citedMemoryIds: ["contact-sarah"],
    });
    const result = await resolveWithLlm(request(), { id: "intent-dose", resolvedAt: 1 }, { OPENAI_API_KEY: "test" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.intent).toMatchObject({ actionType: "RESCHEDULE", resolver: "local", recipient: { contactId: "contact-sarah" } });
    expect(result.intent.resolverNote).toContain("999 mg");
    expect(result.intent.plan.ics).not.toBeNull();
    expect(result.intent.plan.webhook).toBeNull();
  });
});
