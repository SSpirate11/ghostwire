export const MAX_BODY_BYTES = 64 * 1024;

export type JsonBody = { ok: true; value: unknown } | { ok: false; status: number; error: string };

/** Read a JSON request body with a hard size limit (header and actual bytes). */
export async function readJsonBody(req: Request, maxBytes = MAX_BODY_BYTES): Promise<JsonBody> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return { ok: false, status: 413, error: "Request body too large" };
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) {
    return { ok: false, status: 415, error: "Expected application/json" };
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) return { ok: false, status: 413, error: "Request body too large" };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Body is not valid JSON" };
  }
}
