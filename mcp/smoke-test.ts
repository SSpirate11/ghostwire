#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const transport = new StdioClientTransport({
  command: "npx",
  args: ["--no-install", "tsx", "mcp/ghostwire-server.ts"],
  cwd: root,
  stderr: "pipe",
});
const client = new Client({ name: "ghostwire-smoke-test", version: "0.1.0" });

try {
  await client.connect(transport);
  const tools = await client.listTools();
  const names = tools.tools.map((tool) => tool.name).sort();
  const expected = ["get_context_graph", "simulate_tremor_taps", "trigger_ntfy_test"].sort();
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`Expected tools ${expected.join(", ")}; got ${names.join(", ")}`);
  }

  // This is the safe, read-only tool. The smoke test never sends a real notification.
  const result = await client.callTool({ name: "get_context_graph", arguments: {} });
  if (result.isError || !Array.isArray(result.content) || result.content.length === 0) {
    throw new Error("get_context_graph returned no content");
  }
  const first = result.content[0];
  if (!first || first.type !== "text" || !first.text.includes('"shortcuts"')) {
    throw new Error("get_context_graph did not return the expected graph");
  }
  console.log(`MCP smoke PASS: ${names.join(", ")}; get_context_graph returned ${first.text.length} characters.`);
} finally {
  await client.close();
}
