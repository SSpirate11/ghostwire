import { NextResponse } from "next/server";
import { checkReferences } from "@/lib/agent/context";
import { resolveWithLlm } from "@/lib/agent/llmResolver";
import { defaultMeta } from "@/lib/agent/localResolver";
import { resolveRequestSchema, type ResolveResponse } from "@/lib/agent/types";
import { readJsonBody } from "@/lib/http/readJson";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(body: ResolveResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

/**
 * Drafts an intent from a Morse submission. Never dispatches anything: the result
 * goes to the Safety Gate in the browser.
 */
export async function POST(req: Request) {
  const body = await readJsonBody(req);
  if (!body.ok) return reply({ ok: false, reason: "INVALID_REQUEST", message: body.error }, body.status);

  const parsed = resolveRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return reply(
      {
        ok: false,
        reason: "INVALID_REQUEST",
        message: "Invalid resolve request",
        details: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      400,
    );
  }
  const refErrors = checkReferences(parsed.data.context);
  if (refErrors.length) {
    return reply({ ok: false, reason: "INVALID_CONTEXT", message: "Context Memory has broken references", details: refErrors }, 400);
  }

  const result = await resolveWithLlm(parsed.data, defaultMeta(), {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL,
  });
  return reply(result);
}
