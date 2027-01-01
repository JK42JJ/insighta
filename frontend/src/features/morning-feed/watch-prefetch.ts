import {
  fetchMorningFeedHistory,
  fetchMorningPagesHome,
  fetchWatchToday,
  type FeedHistoryItem,
  type MorningHomePages,
} from '@/features/morning-cards/api';
import { startEdition } from '@/features/edition/edition-start';

/*
 * The watch screen's first two reads (today's state, 이전 주제), started together with the flag
 * check instead of after it (first open measured 2026-11-13: status → chunk → today/history ran
 * one after another). Taken once by MorningWatchLive; a later visit reads fresh.
 */
/**
 * [today's state, 이전 주제, home briefs]. today is null for a participant (decision 2026-11-14
 * user test): briefs are read first, and only the main account's experiment reads today's
 * videos, so a participant never asks a route that is closed to them.
 */
type WatchStart = [
  Awaited<ReturnType<typeof fetchWatchToday>> | null,
  FeedHistoryItem[],
  MorningHomePages | null,
];

/** The daily home's briefs are optional: unreadable = the experiment's input screen. */
function readHomePages(): Promise<MorningHomePages | null> {
  return fetchMorningPagesHome().catch((): null => null);
}

/** One more try after a failed brief read before anything else is asked. */
const HOME_RETRY_MS = 600;

async function readStart(): Promise<WatchStart> {
  // a participant may only read briefs: a failed read is tried again rather than falling back to
  // the experiment's routes (which answer 403 for them)
  let pages = await readHomePages();
  if (!pages) {
    await new Promise((r) => setTimeout(r, HOME_RETRY_MS));
    pages = await readHomePages();
  }
  if (pages && pages.experiment === false && pages.cells && pages.cells.length > 0) {
    // the day's other briefs and the first stills are read while the screen's code arrives
    startEdition(pages);
    return [null, [], pages];
  }
  const [today, history] = await Promise.all([
    fetchWatchToday(),
    // 이전 주제 is optional: when it cannot be read the section is simply not drawn
    fetchMorningFeedHistory().catch((): FeedHistoryItem[] => []),
  ]);
  return [today, history, pages];
}

let pending: Promise<WatchStart> | null = null;

export function prefetchWatchStart(): void {
  if (pending) return;
  pending = readStart();
  // a failed prefetch is read again by the screen, never left as an unhandled rejection
  pending.catch(() => {
    pending = null;
  });
}

/** The prefetched reads if they were started, else a fresh read. */
export function takeWatchStart(): Promise<WatchStart> {
  const p = pending;
  pending = null;
  return p ?? readStart();
}

/** The reader's address without a test screen or the swipe deck. */
const READER_PATH = '/morning-cards';
const NOT_READER = /[?&](fixture=1|view=deck)(&|$)/;
/** Where the sign-in is kept between visits (supabase-js). */
const SESSION_KEY = /^sb-.+-auth-token$/;

/**
 * Called when the app's code starts: for a signed-in reader on the reader's address the first
 * reads go out at once, not after the sign-in check, the route and the flag check are drawn
 * (measured 2026-12-20 on a 4x slower CPU and 4G: 0.5 s later). Signed out: nothing is asked.
 */
export function startReaderEarly(
  loc: Pick<Location, 'pathname' | 'search'> = window.location
): boolean {
  if (loc.pathname !== READER_PATH || NOT_READER.test(loc.search)) return false;
  try {
    const keys = Object.keys(window.localStorage);
    if (!keys.some((k) => SESSION_KEY.test(k))) return false;
  } catch {
    return false;
  }
  prefetchWatchStart();
  return true;
}
