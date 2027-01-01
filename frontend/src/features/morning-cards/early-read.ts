/*
 * Answers asked for by index.html before the app's code arrived (the reader's address, signed in):
 * the home's briefs and the day's other briefs. Each is taken once, and only for the sign-in it
 * was asked with; without one the caller reads as usual.
 */

interface EarlyReads {
  token: string;
  home: Promise<unknown> | null;
  pages: Record<string, Promise<unknown> | undefined>;
}

function early(token: string | undefined): EarlyReads | null {
  if (typeof window === 'undefined' || !token) return null;
  const e = (window as Window & { __edEarly?: EarlyReads }).__edEarly;
  return e && e.token === token ? e : null;
}

/** The home's answer asked for early, or null (never asked, another sign-in, failed, taken). */
export async function takeEarlyHome<T>(token: string | undefined): Promise<T | null> {
  const e = early(token);
  if (!e?.home) return null;
  const p = e.home;
  e.home = null;
  return ((await p.catch((): null => null)) as T | null) ?? null;
}

/** One brief's answer asked for early, or null. Waits for the home's answer, which asks for them. */
export async function takeEarlyPage<T>(
  token: string | undefined,
  cell: string,
  date: string
): Promise<T | null> {
  const e = early(token);
  if (!e) return null;
  const key = cell + '|' + date;
  const p = e.pages[key];
  if (!p) return null;
  e.pages[key] = undefined;
  return ((await p.catch((): null => null)) as T | null) ?? null;
}

/** Forgets what was asked early: a later read of the home is of another persona or day. */
export function dropEarly(): void {
  if (typeof window === 'undefined') return;
  delete (window as Window & { __edEarly?: EarlyReads }).__edEarly;
}
