import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkFetchTarget, checkRedirect, type TargetCheck } from './url-guard.ts';

const ALLOWED_ORIGINS = [
  'https://insighta.one',
  'https://www.insighta.one',
  'https://stg.insighta.one',
  'http://localhost:8081',
  'http://localhost:5173',
];

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
}

/** Redirect hops followed before the request is abandoned. */
const MAX_REDIRECTS = 5;

/** One hop's deadline. The whole request stops far inside the platform timeout. */
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Bytes of HTML read. A card link needs its <head>; reading an arbitrarily large
 * body into memory is how this function was also a way to spend the project's
 * memory on someone else's file.
 */
const MAX_HTML_BYTES = 512 * 1024;

const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

function jsonResponse(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function isRedirect(status: number) {
  return REDIRECT_STATUSES.includes(status);
}

/**
 * Read at most `maxBytes` of the response body and decode it. The reader is
 * cancelled as soon as the cap is reached, so the transfer stops instead of
 * being buffered and then discarded.
 */
async function readCappedText(response: Response, maxBytes: number): Promise<string> {
  const body = response.body;
  if (!body) return '';

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const chunk = value.byteLength > maxBytes - total ? value.subarray(0, maxBytes - total) : value;
      chunks.push(chunk);
      total += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) break;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // The stream is already closed or errored; nothing to release.
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/** One request to an already-validated target. Redirects are never followed here. */
async function requestTarget(url: string): Promise<Response> {
  return await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; InsightaBot/1.0)',
      'Accept': 'text/html',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

console.log("fetch-url-metadata Edge Function loaded");

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  // --no-verify-jwt in deploy.yml means the platform does not check the caller,
  // so this function does (issue #526). The browser reaches it through
  // supabase.functions.invoke, which carries the signed-in user's JWT.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return jsonResponse(req, { error: 'Authorization required' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('[fetch-url-metadata] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing');
    return jsonResponse(req, { error: 'Function is not configured' }, 500);
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);

  if (authError || !user) {
    console.error('[fetch-url-metadata] Auth failed:', authError?.message);
    return jsonResponse(req, { error: 'Invalid user token' }, 401);
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON body' }, 400);
  }

  const input = (payload as { url?: unknown } | null)?.url;
  if (input === undefined || input === null) {
    return jsonResponse(req, { error: 'URL is required' }, 400);
  }

  // Everything below requests only a URL that passed url-guard, and every
  // redirect hop passes through it again.
  let target: URL;
  const initial = checkFetchTarget(input);
  if (!initial.ok) {
    console.warn('[fetch-url-metadata] Refused target:', initial.reason);
    return jsonResponse(req, { error: `URL not allowed: ${initial.reason}` }, 400);
  }
  target = initial.url;

  try {
    let response = await requestTarget(target.toString());
    let hops = 0;

    while (isRedirect(response.status)) {
      const location = response.headers.get('location');
      if (!location) break;
      if (hops >= MAX_REDIRECTS) {
        return jsonResponse(req, { error: 'Too many redirects' }, 502);
      }

      try {
        await response.body?.cancel();
      } catch {
        // Body already released.
      }

      const hop: TargetCheck = checkRedirect(target, location);
      if (!hop.ok) {
        console.warn('[fetch-url-metadata] Refused redirect:', hop.reason);
        return jsonResponse(req, { error: `Redirect not allowed: ${hop.reason}` }, 400);
      }

      target = hop.url;
      hops += 1;
      response = await requestTarget(target.toString());
    }

    if (isRedirect(response.status)) {
      return jsonResponse(req, { error: 'Too many redirects' }, 502);
    }

    if (!response.ok) {
      return jsonResponse(req, { error: `Failed to fetch URL: ${response.status}` }, 502);
    }

    const html = await readCappedText(response, MAX_HTML_BYTES);

    // Extract OG metadata
    const getMetaContent = (property: string): string | null => {
      const patterns = [
        new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
        new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${property}["']`, 'i'),
        new RegExp(`<meta[^>]+name=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
        new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${property}["']`, 'i'),
      ];
      for (const pattern of patterns) {
        const match = html.match(pattern);
        if (match) return match[1] ?? null;
      }
      return null;
    };

    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);

    const metadata = {
      title: getMetaContent('og:title') || getMetaContent('twitter:title') || (titleMatch ? titleMatch[1]?.trim() ?? null : null),
      description: getMetaContent('og:description') || getMetaContent('twitter:description') || getMetaContent('description'),
      image: getMetaContent('og:image') || getMetaContent('twitter:image'),
      siteName: getMetaContent('og:site_name'),
      url: getMetaContent('og:url') || target.toString(),
    };

    return jsonResponse(req, metadata);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('[fetch-url-metadata] Fetch failed:', errorMessage);
    return jsonResponse(req, { error: 'Failed to fetch URL' }, 502);
  }
});
