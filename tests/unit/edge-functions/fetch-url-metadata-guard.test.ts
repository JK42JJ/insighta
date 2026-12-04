/**
 * #526: fetch-url-metadata is deployed with --no-verify-jwt and fetches a URL a
 * user pasted, so the URL itself is the attack surface. These tests pin the
 * guard that stands between the caller's string and the outbound request, and
 * the wiring in index.ts that makes sure the request goes through it.
 *
 * The IPv4 entries include the obfuscated spellings (decimal, hex, octal,
 * short form) because those are the ones a filter written against
 * "127.0.0.1" misses. The WHATWG URL parser normalises them, so what this file
 * proves is the whole path: string in, parsed host out.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  checkFetchTarget,
  checkRedirect,
  isBlockedIpv4,
  isBlockedIpv6,
  normalizeHost,
  parseIpv4,
  parseIpv6,
} from '../../../supabase/functions/fetch-url-metadata/url-guard';

function refusal(url: unknown): string {
  const result = checkFetchTarget(url);
  if (result.ok) throw new Error(`expected ${JSON.stringify(url)} to be refused`);
  return result.reason;
}

function acceptance(url: string): URL {
  const result = checkFetchTarget(url);
  if (!result.ok) throw new Error(`expected ${url} to be accepted, refused with: ${result.reason}`);
  return result.url;
}

describe('checkFetchTarget refuses the SSRF targets named in #526', () => {
  it.each([
    // IPv4 private, loopback, link-local, CGNAT, reserved
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/',
    'http://10.255.255.254/',
    'http://172.16.0.1/',
    'http://172.31.255.255/',
    'http://192.168.0.1/',
    'http://127.0.0.1/',
    'http://127.1.2.3:443/',
    'http://100.64.0.1/',
    'http://0.0.0.0/',
    'http://192.0.0.8/',
    'http://192.0.2.10/',
    'http://198.18.0.1/',
    'http://198.51.100.7/',
    'http://203.0.113.9/',
    'http://224.0.0.1/',
    'http://240.0.0.1/',
    'http://255.255.255.255/',
    // the same addresses spelled the ways a naive filter misses
    'http://2130706433/',
    'http://0x7f.1/',
    'http://017700000001/',
    'http://127.1/',
    // IPv6
    'http://[::1]/',
    'http://[::]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[fc00::1]/',
    'http://[fd12:3456:789a::1]/',
    'http://[fe80::1]/',
    'http://[fec0::1]/',
    'http://[ff02::1]/',
    'http://[2001:db8::1]/',
    'http://[64:ff9b::a00:1]/',
    'http://[2002:7f00:1::]/',
    // internal names
    'http://localhost/',
    'http://localhost:3000/',
    'http://localhost./',
    'http://LOCALHOST/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://metadata/',
    'http://instance-data/',
    'http://printer.local/',
    'http://redis.internal/',
    'http://api.svc/',
    'http://insighta-api.insighta.svc.cluster.local/',
    'http://router.lan/',
    'http://intranet/',
  ])('%s', (url) => {
    expect(checkFetchTarget(url).ok).toBe(false);
  });

  it.each([
    'ftp://example.com/file',
    'file:///etc/passwd',
    'gopher://example.com/',
    'data:text/html,<title>x</title>',
    'javascript:alert(1)',
    'ws://example.com/',
  ])('refuses a non-http scheme: %s', (url) => {
    expect(refusal(url)).toContain('scheme');
  });

  it.each(['http://example.com:8080/', 'http://example.com:6379/', 'https://example.com:6443/'])(
    'refuses a port a card link does not use: %s',
    (url) => {
      expect(refusal(url)).toContain('port');
    }
  );

  it.each(['', '   ', 'example.com', 'http://', 'not a url', 'http://exa mple.com/'])(
    'refuses input that is not a URL: %j',
    (url) => {
      expect(checkFetchTarget(url).ok).toBe(false);
    }
  );

  it('refuses a URL that is not a string at all', () => {
    expect(checkFetchTarget(undefined).ok).toBe(false);
    expect(checkFetchTarget({ url: 'https://example.com' }).ok).toBe(false);
    expect(checkFetchTarget(42).ok).toBe(false);
  });

  it('refuses a URL longer than the parse bound', () => {
    expect(refusal(`https://example.com/${'a'.repeat(2048)}`)).toContain('long');
  });
});

describe('checkFetchTarget keeps accepting the links users actually paste', () => {
  it.each([
    'https://example.com',
    'https://www.insighta.one/mandala/42',
    'https://sub.example.co.kr/a/b?c=d#e',
    'http://example.com/',
    'https://example.com:443/',
    'http://example.com:80/',
    'HTTP://Example.COM/Path',
    'https://8.8.8.8/',
    'https://[2606:4700:4700::1111]/',
    '  https://example.com/trimmed  ',
    'https://user:password@example.com/',
    'https://xn--9n2bp8q.co.kr/',
  ])('%s', (url) => {
    expect(checkFetchTarget(url).ok).toBe(true);
  });

  it('returns the parsed URL, so the request cannot use a different spelling', () => {
    expect(acceptance('https://example.com:443/a').hostname).toBe('example.com');
    expect(acceptance('https://example.com:443/a').port).toBe('');
  });
});

describe('checkRedirect re-checks every hop against the same rules', () => {
  const origin = new URL('https://example.com/article');

  it('accepts a relative and an absolute public location', () => {
    expect(checkRedirect(origin, '/next').ok).toBe(true);
    expect(checkRedirect(origin, 'https://other.example.org/x').ok).toBe(true);
  });

  it.each([
    'http://169.254.169.254/latest/meta-data/',
    '//169.254.169.254/latest/meta-data/',
    '//localhost:8080/admin',
    'http://127.0.0.1/',
    'https://example.com:9090/metrics',
    'file:///etc/passwd',
  ])('refuses a redirect to %s', (location) => {
    expect(checkRedirect(origin, location).ok).toBe(false);
  });

  it('resolves a relative location before checking it', () => {
    const result = checkRedirect(origin, '/next');
    expect(result.ok && result.url.toString()).toBe('https://example.com/next');
  });
});

describe('address parsing', () => {
  it('parses a dotted quad and rejects malformed ones', () => {
    expect(parseIpv4('192.168.0.1')).toEqual([192, 168, 0, 1]);
    expect(parseIpv4('1.2.3')).toBeNull();
    expect(parseIpv4('256.1.1.1')).toBeNull();
    expect(parseIpv4('1.2.3.4.5')).toBeNull();
    expect(parseIpv4('example.com')).toBeNull();
  });

  it('classifies IPv4 ranges', () => {
    expect(isBlockedIpv4([169, 254, 169, 254])).toBe(true);
    expect(isBlockedIpv4([172, 15, 255, 255])).toBe(false);
    expect(isBlockedIpv4([172, 32, 0, 1])).toBe(false);
    expect(isBlockedIpv4([100, 63, 255, 255])).toBe(false);
    expect(isBlockedIpv4([100, 128, 0, 1])).toBe(false);
    expect(isBlockedIpv4([8, 8, 8, 8])).toBe(false);
  });

  it('parses IPv6 in its compressed and expanded forms', () => {
    expect(parseIpv6('[::1]')).toHaveLength(16);
    expect(parseIpv6('::1')).toHaveLength(16);
    expect(parseIpv6('1:2:3:4:5:6:7:8')).toHaveLength(16);
    expect(parseIpv6('1:2:3:4:5:6:7::')).toHaveLength(16);
    expect(parseIpv6('::ffff:127.0.0.1')).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 127, 0, 0, 1,
    ]);
    expect(parseIpv6('1::2::3')).toBeNull();
    expect(parseIpv6('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(parseIpv6('gggg::1')).toBeNull();
  });

  it('classifies IPv6 ranges', () => {
    const bytes = (address: string): number[] => {
      const parsed = parseIpv6(address);
      if (!parsed) throw new Error(`not an address: ${address}`);
      return parsed;
    };
    expect(isBlockedIpv6(bytes('::1'))).toBe(true);
    expect(isBlockedIpv6(bytes('febf::1'))).toBe(true);
    expect(isBlockedIpv6(bytes('fec0::1'))).toBe(true);
    expect(isBlockedIpv6(bytes('fdff::1'))).toBe(true);
    expect(isBlockedIpv6(bytes('2606:4700:4700::1111'))).toBe(false);
    expect(isBlockedIpv6(bytes('64:ff9b::808:808'))).toBe(false);
  });

  it('normalises case and the trailing dot of a fully qualified name', () => {
    expect(normalizeHost('LocalHost.')).toBe('localhost');
    expect(normalizeHost('EXAMPLE.COM')).toBe('example.com');
  });
});

describe('index.ts sends every request through the guard', () => {
  const source = readFileSync(
    join(__dirname, '../../../supabase/functions/fetch-url-metadata/index.ts'),
    'utf8'
  );

  it('verifies the caller before touching the URL', () => {
    expect(source).toMatch(/auth\.getUser\(/);
    expect(source).toMatch(/Authorization required/);
    expect(source).toMatch(/Invalid user token/);
  });

  it('validates the target and does not let fetch follow redirects itself', () => {
    expect(source).toMatch(/checkFetchTarget\(/);
    expect(source).toMatch(/checkRedirect\(/);
    expect(source).toMatch(/redirect:\s*'manual'/);
  });
});
