import type { MorningHomePages, MorningPage } from '@/features/morning-cards/api';
import { createBriefCache, type BriefCache } from '@/features/morning-feed/brief-cache';
import { loadThumb, savesData, thumbTier, thumbUrl } from '@/features/morning-feed/thumb-load';

/*
 * The edition's reads that do not wait for its screen: the briefs of the day's fields and the
 * stills at the head of each, started as soon as the home's briefs are known (measured
 * 2026-12-20 on a 4x slower CPU and 4G: the briefs were asked 0.7 s after the home and the
 * stills 0.5 s after the briefs, each step waiting for the screen's code; the frames of the
 * stills were drawn empty first).
 */

/** The stills at the head of a brief (EditionArticle draws as many). */
export const HEAD_STILLS = 3;
/** The widest the app is drawn (px): the frame's size on a wide screen. */
const FRAME_MAX_W = 430;
/** The longest a screen waits for the first still of the brief it will show (ms). */
export const STILL_WAIT_MS = 900;

/** Reads the stills at the head of a brief; resolves when the first one can be drawn at once. */
export function warmStills(page: MorningPage, sharp: boolean): Promise<void> {
  const ids = page.videos.slice(0, HEAD_STILLS).map((v) => v.video_id);
  if (ids.length === 0 || typeof Image === 'undefined') return Promise.resolve();
  const first = new Promise<void>((resolve) => {
    ids.forEach((id, i) => {
      const img = new Image();
      if (i === 0) {
        const done = (): void => {
          const ready = img.decode ? img.decode().catch(() => undefined) : Promise.resolve();
          void ready.then(() => resolve());
        };
        img.onload = done;
        img.onerror = () => resolve();
      }
      img.src = thumbUrl(id, 'mqdefault');
    });
  });
  if (sharp && !savesData()) {
    const w = Math.min(window.innerWidth, FRAME_MAX_W);
    const want = thumbTier(w, window.devicePixelRatio || 1, false);
    if (want !== 'mqdefault') loadThumb(ids[0]!, want, () => undefined, {});
  }
  return first;
}

/** At most `ms`, however long `p` takes. */
export function atMost(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    void p.then(
      () => {
        clearTimeout(t);
        resolve();
      },
      () => {
        clearTimeout(t);
        resolve();
      }
    );
  });
}

/**
 * The briefs of a home, being read: the one the reader lands on first (`first`, else the home's
 * own) with its stills, then the others. `ready` resolves when the landing brief's first still
 * can be drawn (or was given up on).
 */
export function readEdition(
  home: MorningHomePages,
  first?: string | null,
  /** The app's code is still arriving: only the briefs and the landing brief's small stills. */
  light = false
): { cache: BriefCache; ready: Promise<void> } {
  const cache = createBriefCache();
  if (home.current) cache.seed(home.current);
  const landing = home.others.find((o) => o.domain === first);
  const others = home.others.filter((o) => o !== landing);
  const stillsOf = (p: Promise<MorningPage | null>, sharp: boolean): Promise<void> =>
    p.then((page) => (page ? warmStills(page, sharp) : undefined)).catch(() => undefined);
  let ready: Promise<void>;
  if (landing) {
    ready = stillsOf(cache.load(landing.domain, landing.seen_date), !light);
    if (home.current && !light) void warmStills(home.current, false);
  } else {
    ready = home.current ? warmStills(home.current, !light) : Promise.resolve();
  }
  for (const o of others) {
    const read = cache.load(o.domain, o.seen_date);
    // measured 2026-12-20 (4x slower CPU, 4G): 21 stills and a sharp one asked for while the
    // screens' code was arriving made that code 0.5 s later; the app reads the stills of the
    // pages next to the one on screen once it is drawn
    if (light) void read.catch(() => undefined);
    else void stillsOf(read, false);
  }
  return { cache, ready };
}

let started: { home: MorningHomePages; cache: BriefCache } | null = null;

/** Starts the reads for the home the app opens with (once). */
export function startEdition(home: MorningHomePages): void {
  if (started || !home.current) return;
  started = { home, cache: readEdition(home, null, true).cache };
}

/** The reads started for this home, if any: taken once by the screen. */
export function takeEdition(home: MorningHomePages): BriefCache | undefined {
  const s = started;
  started = null;
  return s && s.home === home ? s.cache : undefined;
}
