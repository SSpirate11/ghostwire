import { NextResponse } from "next/server";
import { configuredProvider } from "@/lib/agent/llmResolver";

export const dynamic = "force-dynamic";

/** Which resolver is active. Reports only whether a key exists, never the key itself. */
export function GET() {
  const provider = configuredProvider({
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  });
  return NextResponse.json({
    resolver: provider ?? "local",
    dryRun: process.env.GHOSTWIRE_DISPATCH_DRY_RUN === "1",
  });
}
