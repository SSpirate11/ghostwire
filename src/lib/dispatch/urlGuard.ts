import { BlockList, isIP } from "node:net";

/**
 * Server-side SSRF guard for user-supplied webhook URLs. Only public HTTPS hosts are
 * allowed; every address the hostname resolves to must be public.
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["64:ff9b::", 96],
  ["2001:db8::", 32],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

export function isPrivateAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, "");
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, "ipv4");
  if (family === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return blocked.check(mapped[1]!, "ipv4");
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(ip)) return true; // hex-form mapped IPv4: refuse
    return blocked.check(ip, "ipv6");
  }
  return true; // not an IP at all: treat as unsafe
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export type Lookup = (hostname: string) => Promise<{ address: string; family: number }[]>;

export async function assertPublicHttpsUrl(raw: string, lookup: Lookup): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Webhook URL is not a valid URL");
  }
  if (url.protocol !== "https:") throw new UnsafeUrlError("Webhook URL must use https");
  if (url.username || url.password) throw new UnsafeUrlError("Webhook URL must not contain credentials");
  if (url.port && url.port !== "443") throw new UnsafeUrlError("Webhook URL must use the default https port");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UnsafeUrlError("Webhook URL must be a public host");
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new UnsafeUrlError("Webhook URL points at a private address");
    return url;
  }
  const addresses = await lookup(host);
  if (!addresses.length) throw new UnsafeUrlError("Webhook host did not resolve");
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UnsafeUrlError("Webhook host resolves to a private address");
  }
  return url;
}
