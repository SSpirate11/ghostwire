#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { contextSchema, checkReferences, type ContextMemory } from "../src/lib/agent/context";
import { decodeText } from "../src/lib/morse/codes";
import { generateTremorTaps } from "../src/lib/morse/tremorSim";
import { sendNtfy, TOPIC_RE } from "../src/lib/dispatch/ntfy";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CONTEXT_PATH = resolve(ROOT, "src/data/context.json");

async function readContext(): Promise<ContextMemory> {
  const raw: unknown = JSON.parse(await readFile(CONTEXT_PATH, "utf8"));
  const context = contextSchema.parse(raw);
  const errors = checkReferences(context);
  if (errors.length) throw new Error(`Context Memory has invalid references: ${errors.join("; ")}`);
  return context;
}

function contextGraph(context: ContextMemory) {
  const edges: { from: string; relation: string; to: string }[] = [];
  for (const medication of context.medications) {
    if (medication.notifyContactId) edges.push({ from: medication.id, relation: "notifies", to: medication.notifyContactId });
  }
  for (const event of context.events) {
    if (event.contactId) edges.push({ from: event.id, relation: "involves", to: event.contactId });
  }
  for (const shortcut of context.shortcuts) {
    for (const [relation, target] of [
      ["contacts", shortcut.contactId],
      ["acts_on_event", shortcut.eventId],
      ["cites_conflict", shortcut.conflictEventId],
      ["controls_room", shortcut.roomId],
    ] as const) {
      if (target) edges.push({ from: shortcut.id, relation, to: target });
    }
    for (const medicationId of shortcut.medicationIds ?? []) {
      edges.push({ from: shortcut.id, relation: "logs_medication", to: medicationId });
    }
  }
  edges.push({ from: context.room.id, relation: "dispatches_to", to: context.room.webhookEndpointId });

  return {
    source: "src/data/context.json",
    version: context.version,
    user: { id: context.user.id, name: context.user.name },
    counts: {
      contacts: context.contacts.length,
      medications: context.medications.length,
      events: context.events.length,
      shortcuts: context.shortcuts.length,
      endpoints: 2,
    },
    shortcuts: context.shortcuts.map((s) => ({ id: s.id, code: s.code, action: s.action, label: s.label })),
    contacts: context.contacts.map((c) => ({ id: c.id, name: c.name, role: c.role, emergencyPriority: c.emergencyPriority })),
    medications: context.medications.map((m) => ({ id: m.id, name: m.name, dose: m.dose, schedule: m.schedule })),
    events: context.events.map((e) => ({ id: e.id, title: e.title, dayOffset: e.dayOffset, start: e.start })),
    endpoints: {
      push: { id: context.endpoints.push.id, provider: "ntfy", topic: context.endpoints.push.topic || "<per-session random topic>" },
      webhook: { id: context.endpoints.webhook.id, configured: Boolean(context.endpoints.webhook.url) },
    },
    edges,
  };
}

const server = new McpServer({ name: "ghostwire", version: "0.1.0" });

server.registerTool(
  "get_context_graph",
  {
    title: "Get GhostWire context graph",
    description:
      "Read and validate src/data/context.json, then summarize its grounded records and ID relationships. This is read-only and never includes localStorage edits.",
    inputSchema: {},
  },
  async () => {
    try {
      const graph = contextGraph(await readContext());
      return { content: [{ type: "text" as const, text: JSON.stringify(graph, null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
    }
  },
);

server.registerTool(
  "simulate_tremor_taps",
  {
    title: "Simulate tremor-affected Morse taps",
    description:
      "Generate deterministic, realistic millisecond press timings with uneven dots/dashes, sub-35ms bounce noise, and optional three-tap calibration. Useful for testing GhostWire's adaptive calibrator.",
    inputSchema: {
      input: z.string().min(1).max(80).describe('Letters such as "SR" or spaced Morse such as "... .-."'),
      seed: z.number().int().min(0).max(0xffffffff).default(1844),
      dotMs: z.number().int().min(45).max(1000).default(170),
      dashMs: z.number().int().min(80).max(3000).default(520),
      jitter: z.number().min(0).max(0.35).default(0.22),
      bounceProbability: z.number().min(0).max(0.8).default(0.2),
      includeCalibration: z.boolean().default(true),
    },
  },
  async ({ input, seed, dotMs, dashMs, jitter, bounceProbability, includeCalibration }) => {
    if (dashMs < dotMs * 1.5) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: "dashMs must be at least 1.5 times dotMs, matching the adaptive calibration invariant." }],
      };
    }
    const sequence = generateTremorTaps(input, { seed, dotMs, dashMs, jitter, bounceProbability, includeCalibration });
    const payload = {
      input,
      morse: sequence.morse,
      decoded: decodeText(sequence.morse),
      settings: sequence.settings,
      summary: `${sequence.presses.length} raw presses, ${sequence.bounces} rejected bounces, ${sequence.totalMs}ms total`,
      presses: sequence.presses.map((p) => ({ ...p, durationMs: p.upAt - p.downAt })),
    };
    return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
  },
);

server.registerTool(
  "trigger_ntfy_test",
  {
    title: "Send a GhostWire ntfy test",
    description:
      "Send one real test notification to an explicitly supplied public ntfy.sh topic. This has an external side effect and is intentionally not auto-approved in Kiro.",
    inputSchema: {
      topic: z.string().regex(TOPIC_RE, "Use 1-64 letters, digits, underscores or dashes"),
      message: z.string().min(1).max(500).default("GhostWire MCP push delivery test: the single wire is live."),
    },
  },
  async ({ topic, message }) => {
    const result = await sendNtfy({
      topic,
      title: "GhostWire MCP delivery test",
      message,
      priority: 3,
      tags: ["satellite", "test_tube"],
    });
    if (!result.ok) {
      return { isError: true, content: [{ type: "text" as const, text: `ntfy test failed: ${result.error ?? `HTTP ${result.status}`}` }] };
    }
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({ delivered: true, topic, status: result.status, messageId: result.id ?? null, receiver: `https://ntfy.sh/${topic}` }, null, 2),
        },
      ],
    };
  },
);

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
  console.error("GhostWire MCP server running over stdio");
}

main().catch((error: unknown) => {
  console.error("GhostWire MCP server failed:", error);
  process.exitCode = 1;
});
