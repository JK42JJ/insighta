/**
 * Target validation for `fetch-url-metadata` (issue #526).
 *
 * The function fetches a URL a user pasted, so the URL is untrusted input, and
 * the request leaves from wherever the Edge Function stands: the edge runtime's
 * own network, the Supabase project's internal services, and -- through a
 * link-local address such as 169.254.169.254 -- whatever metadata endpoint is
 * reachable from there. `deploy.yml` deploys every function with
 * `--no-verify-jwt`, so nothing upstream of this file refuses a request.
 *
 * Two things therefore happen before any request is made, and again on every
 * redirect hop (the function asks `fetch` not to follow redirects at all):
 *
 *   1. The scheme and port are restricted to those a card link can legitimately
 *      use.
 *   2. The host is refused when it is an address in a private, loopback,
 *      link-local, carrier-grade-NAT, multicast or reserved range, or a name
 *      that only an internal network can resolve (localhost, *.local,
 *      *.internal, *.svc, single-label names).
 *
 * The WHATWG URL parser normalises the obfuscated IPv4 forms before this module
 * sees them (http://2130706433/, http://0x7f.1/, http://017700000001/ and
 * http://127.1/ all arrive as 127.0.0.1), so matching on the parsed hostname is
 * sufficient for those; this module still parses the dotted quad itself so the
 * range table reads as the range table, and parses IPv6 because the URL type
 * keeps it in hex form.
 *
 * Known gap, deliberately left open and recorded in the PR: a public host name
 * that resolves to a private address (DNS rebinding, or a name such as
 * 127.0.0.1.nip.io) is not resolved before the request, because the edge
 * runtime exposes no DNS API to the function.
 *
 * This module is pure: no Deno APIs, no network. `index.ts` imports it, and
 * `tests/unit/edge-functions/fetch-url-metadata-guard.test.ts` exercises it
 * directly.
 */

/** Longest URL accepted. Card links are far shorter; this bounds the parse. */
export const MAX_URL_LENGTH = 2048;

const ALLOWED_PROTOCOLS = ['http:', 'https:'];

/**
 * Empty means the scheme's default port (`https://x` and `https://x:443/` both
 * arrive here as ''). Anything else is refused: internal services answer on
 * ports a card link does not use (6443 kube-apiserver, 9090 prometheus, 8080
 * admin UIs, 6379 redis).
 */
const ALLOWED_PORTS = ['', '80', '443'];

/** Names that resolve, or are answerable, only inside a network. */
const BLOCKED_HOSTS = [
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
];

/**
 * Suffixes that belong to a private namespace. `.svc` and `.cluster.local` are
 * the in-cluster DNS names of the Kubernetes deployment this repository ships;
 * `.local` is mDNS; `.home.arpa` is RFC 8375.
 */
const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.intranet',
  '.lan',
  '.corp',
  '.private',
  '.home.arpa',
  '.svc',
  '.cluster.local',
  '.test',
  '.invalid',
  '.example',
];

export type TargetCheck = { ok: true; url: URL } | { ok: false; reason: string };

function reject(reason: string): TargetCheck {
  return { ok: false, reason };
}

/** Parse a dotted quad. Returns null for anything else, including 1.2.3 and 256.1.1.1. */
export function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

/** True for every IPv4 address a request from a server must not be aimed at. */
export function isBlockedIpv4(octets: number[]): boolean {
  const [a = 0, b = 0, c = 0] = octets;

  if (a === 0) return true; // 0.0.0.0/8, "this network"
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10, CGNAT
  if (a === 127) return true; // 127.0.0.0/8, loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16, link-local (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24, TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24, 6to4 relay
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15, benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24, TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24, TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, 255.255.255.255

  return false;
}

/** One colon-separated group to two bytes, or null when it is not a group. */
function ipv6GroupToBytes(group: string): number[] | null {
  if (group.includes('.')) {
    const v4 = parseIpv4(group);
    if (!v4) return null;
    const [a = 0, b = 0, c = 0, d = 0] = v4;
    return [a, b, c, d];
  }
  if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
  const value = parseInt(group, 16);
  return [value >> 8, value & 0xff];
}

/** Parse an IPv6 literal (brackets and zone id tolerated) into its 16 bytes, or null. */
export function parseIpv6(host: string): number[] | null {
  let text = host;
  if (text.startsWith('[')) text = text.slice(1);
  if (text.endsWith(']')) text = text.slice(0, -1);
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  if (!text.includes(':')) return null;

  const halves = text.split('::');
  if (halves.length > 2) return null;

  const toGroups = (part: string | undefined): string[] | null => {
    if (part === undefined || part === '') return [];
    const groups = part.split(':');
    return groups.includes('') ? null : groups;
  };

  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  if (head === null || tail === null) return null;

  const headBytes: number[] = [];
  for (const group of head) {
    const bytes = ipv6GroupToBytes(group);
    if (!bytes) return null;
    headBytes.push(...bytes);
  }

  const tailBytes: number[] = [];
  for (const group of tail) {
    const bytes = ipv6GroupToBytes(group);
    if (!bytes) return null;
    tailBytes.push(...bytes);
  }

  const total = headBytes.length + tailBytes.length;
  if (halves.length === 2) {
    // '::' stands for at least one zero group.
    if (total > 14) return null;
    return [...headBytes, ...new Array<number>(16 - total).fill(0), ...tailBytes];
  }
  return total === 16 ? headBytes : null;
}

/** True for every IPv6 address a request from a server must not be aimed at. */
export function isBlockedIpv6(bytes: number[]): boolean {
  const at = (index: number): number => bytes[index] ?? 0;
  const zeroFrom = (from: number, to: number): boolean => {
    for (let index = from; index < to; index += 1) {
      if (at(index) !== 0) return false;
    }
    return true;
  };
  const embeddedV4 = (offset: number): number[] => [
    at(offset),
    at(offset + 1),
    at(offset + 2),
    at(offset + 3),
  ];

  if (zeroFrom(0, 16)) return true; // ::, unspecified
  if (zeroFrom(0, 15) && at(15) === 1) return true; // ::1, loopback
  if ((at(0) & 0xfe) === 0xfc) return true; // fc00::/7, unique local
  if (at(0) === 0xfe && (at(1) & 0xc0) === 0x80) return true; // fe80::/10, link-local
  if (at(0) === 0xfe && (at(1) & 0xc0) === 0xc0) return true; // fec0::/10, site-local (deprecated)
  if (at(0) === 0xff) return true; // ff00::/8, multicast
  if (at(0) === 0x20 && at(1) === 0x01 && at(2) === 0x0d && at(3) === 0xb8) return true; // 2001:db8::/32

  // Addresses that carry an IPv4 address inside: ::ffff:a.b.c.d (mapped),
  // ::a.b.c.d (compatible), 64:ff9b::/96 (NAT64), 2002::/16 (6to4).
  if (zeroFrom(0, 10) && at(10) === 0xff && at(11) === 0xff) return isBlockedIpv4(embeddedV4(12));
  if (zeroFrom(0, 12)) return isBlockedIpv4(embeddedV4(12));
  if (
    at(0) === 0x00 &&
    at(1) === 0x64 &&
    at(2) === 0xff &&
    at(3) === 0x9b &&
    zeroFrom(4, 12)
  ) {
    return isBlockedIpv4(embeddedV4(12));
  }
  if (at(0) === 0x20 && at(1) === 0x02) return isBlockedIpv4(embeddedV4(2));

  return false;
}

/** Lowercase, and drop the trailing dot of a fully qualified name (localhost.). */
export function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, '');
}

function checkUrl(url: URL): TargetCheck {
  if (!ALLOWED_PROTOCOLS.includes(url.protocol)) {
    return reject(`scheme ${url.protocol} is not allowed`);
  }
  if (!ALLOWED_PORTS.includes(url.port)) {
    return reject(`port ${url.port} is not allowed`);
  }

  const host = normalizeHost(url.hostname);
  if (host === '') return reject('URL has no host');

  const ipv4 = parseIpv4(host);
  if (ipv4) {
    return isBlockedIpv4(ipv4) ? reject(`${host} is a private or reserved address`) : { ok: true, url };
  }

  if (host.includes(':')) {
    const ipv6 = parseIpv6(host);
    if (!ipv6) return reject(`${host} is not a valid address`);
    return isBlockedIpv6(ipv6) ? reject(`${host} is a private or reserved address`) : { ok: true, url };
  }

  if (BLOCKED_HOSTS.includes(host)) return reject(`${host} is an internal host name`);
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return reject(`${host} is an internal host name`);
  }
  // A single-label name only resolves inside a network (a search domain or
  // /etc/hosts); public names always carry a dot.
  if (!host.includes('.')) return reject(`${host} is a single-label host name`);

  return { ok: true, url };
}

/** Validate a URL string a caller supplied. */
export function checkFetchTarget(input: unknown): TargetCheck {
  if (typeof input !== 'string') return reject('URL must be a string');

  const trimmed = input.trim();
  if (trimmed === '') return reject('URL is empty');
  if (trimmed.length > MAX_URL_LENGTH) return reject('URL is too long');

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return reject('URL could not be parsed');
  }

  return checkUrl(url);
}

/**
 * Validate one redirect hop. `location` is resolved against the URL that
 * produced it, so a relative Location or a protocol-relative Location is
 * checked as the absolute URL the next request would actually use.
 */
export function checkRedirect(current: URL, location: string): TargetCheck {
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return reject('redirect location could not be parsed');
  }
  return checkUrl(next);
}
