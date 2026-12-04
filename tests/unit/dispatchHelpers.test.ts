import { describe, expect, it } from "vitest";
import { buildIcs, escapeIcsText, foldIcsLine } from "@/lib/dispatch/ics";
import { buildNtfyRequest, generateSessionTopic } from "@/lib/dispatch/ntfy";
import { isPrivateAddress, assertPublicHttpsUrl } from "@/lib/dispatch/urlGuard";

describe("dispatch helpers", () => {
  it("generates session topics in the required format", () => {
    const topic = generateSessionTopic((array) => {
      array.fill(1);
      return array;
    });
    expect(topic).toMatch(/^ghostwire-[a-z0-9]{8}$/);
  });

  it("builds ntfy POST headers and URL", () => {
    const req = buildNtfyRequest({ topic: "ghostwire-abc12345", title: "SOS: Alex", message: "Help", priority: 5, tags: ["sos"] });
    expect(req.url).toBe("https://ntfy.sh/ghostwire-abc12345");
    expect(req.init).toMatchObject({ method: "POST", body: "Help", headers: { Title: "SOS: Alex", Priority: "5", Tags: "sos" } });
  });

  it("builds escaped, CRLF-terminated RFC 5545 calendar data", () => {
    expect(escapeIcsText("A, B; C\\D\nE")).toBe("A\\, B\\; C\\\\D\\nE");
    expect(foldIcsLine("X".repeat(90))).toContain("\r\n ");
    const ics = buildIcs(
      { uid: "event@ghostwire", sequence: 1, title: "Coffee, updated", date: "2026-11-01", start: "15:00", durationMin: 60, location: "Home", description: "Moved" },
      new Date("2026-10-30T12:00:00Z"),
    );
    expect(ics).toContain("DTSTART:20261101T150000\r\n");
    expect(ics).toContain("DTEND:20261101T160000\r\n");
    expect(ics).toContain("SUMMARY:Coffee\\, updated\r\n");
    expect(ics.endsWith("\r\n")).toBe(true);
  });

  it("rejects SSRF targets and accepts a public HTTPS resolution", async () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.2", "::1", "fc00::1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    await expect(assertPublicHttpsUrl("http://example.com/hook", async () => [{ address: "93.184.216.34", family: 4 }])).rejects.toThrow(/https/);
    await expect(assertPublicHttpsUrl("https://localhost/hook", async () => [{ address: "127.0.0.1", family: 4 }])).rejects.toThrow(/public/);
    const url = await assertPublicHttpsUrl("https://example.com/hook", async () => [{ address: "93.184.216.34", family: 4 }]);
    expect(url.href).toBe("https://example.com/hook");
  });
});
