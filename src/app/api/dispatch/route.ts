import { NextResponse } from "next/server";
import { performDispatch } from "@/lib/dispatch/server";
import { readJsonBody } from "@/lib/http/readJson";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sends a confirmed intent. Rejects with 403 unless it carries a valid Safety Gate DOT confirmation. */
export async function POST(req: Request) {
  const body = await readJsonBody(req);
  if (!body.ok) return NextResponse.json({ ok: false, results: [], error: body.error }, { status: body.status });
  const result = await performDispatch(body.value, {
    GHOSTWIRE_DISPATCH_DRY_RUN: process.env.GHOSTWIRE_DISPATCH_DRY_RUN,
    NTFY_BASE_URL: process.env.NTFY_BASE_URL,
  });
  return NextResponse.json(result.body, { status: result.status, headers: { "cache-control": "no-store" } });
}
