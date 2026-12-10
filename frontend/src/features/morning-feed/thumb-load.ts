/*
 * How a YouTube still is loaded (James 2026-12-11: 썸네일 해상도·로딩 개선).
 *
 * 1. The 320 px still (mqdefault, about 10 kB) is shown at once, so the frame is never empty.
 * 2. The size the frame needs (its CSS width x the screen's pixel ratio) picks the still to load:
 *    no more than the frame can show, and one size down on a data-saving or 2g connection.
 * 3. That still is loaded and decoded off screen and only then put in the frame (no blank frame,
 *    no step-by-step fallback on screen). A missing size (older videos lack maxresdefault; YouTube
 *    answers with a 120x90 grey picture) falls to the next one down.
 * 4. What a video resolved to is remembered for the session: the next frame of that video shows
 *    the sharp still at once.
 * 5. The caller says which frames matter now (the shown one first, its neighbours after it); the
 *    rest wait.
 */

const YT_THUMB = 'https://i.ytimg.com/vi/';

export type ThumbTier = 'mqdefault' | 'hqdefault' | 'sddefault' | 'maxresdefault';

/** The stills by their pixel width. hqdefault and sddefault are 4:3 with bars (cover crops them). */
const TIERS: { q: ThumbTier; w: number }[] = [
  { q: 'mqdefault', w: 320 },
  { q: 'hqdefault', w: 480 },
  { q: 'sddefault', w: 640 },
  { q: 'maxresdefault', w: 1280 },
];
const LOW = 0;
/** The largest still on a data-saving or slow connection (hqdefault). */
const SAVER_MAX = 1;
/** Pixel ratios over this add bytes and no visible detail. */
const DPR_CAP = 3;
/** YouTube's "no such still" picture is 120 px wide. */
const PLACEHOLDER_W = 120;
const SLOW_TYPES = ['slow-2g', '2g'];
const ID_IN_URL = /\/vi(?:_webp)?\/([\w-]{11})\//;

function rank(q: ThumbTier): number {
  return TIERS.findIndex((t) => t.q === q);
}

export function thumbUrl(videoId: string, q: ThumbTier): string {
  return YT_THUMB + videoId + '/' + q + '.jpg';
}

/** The video a YouTube still's address is of. */
export function videoIdOfThumb(url: string | undefined): string | undefined {
  return url ? ID_IN_URL.exec(url)?.[1] : undefined;
}

/** The smallest still that fills a frame of this CSS width on this screen. */
export function thumbTier(cssWidth: number, dpr: number, saver: boolean): ThumbTier {
  const need = cssWidth * Math.min(Math.max(dpr, 1), DPR_CAP);
  let i = TIERS.findIndex((t) => t.w >= need);
  if (i < 0) i = TIERS.length - 1;
  if (saver) i = Math.min(i, SAVER_MAX);
  return TIERS[i].q;
}

/** The reader asked for less data, or the connection is 2g. */
export function savesData(): boolean {
  if (typeof navigator === 'undefined') return false;
  const c = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  return !!c && (c.saveData === true || SLOW_TYPES.includes(c.effectiveType ?? ''));
}

/** Per video: the size asked for and the address it resolved to (null = only the small one). */
const resolved = new Map<string, { want: number; url: string | null }>();

/**
 * The sharp still already resolved for this video: its address, null when the video has none over
 * the small one, undefined when a still this large was not tried yet.
 */
export function knownThumb(videoId: string, want: ThumbTier): string | null | undefined {
  const r = resolved.get(videoId);
  return r && r.want >= rank(want) ? r.url : undefined;
}

/** The sharpest still of this video resolved so far, whatever size was asked. */
export function bestKnownThumb(videoId: string | undefined): string | undefined {
  return (videoId && resolved.get(videoId)?.url) || undefined;
}

export function forgetThumbs(): void {
  resolved.clear();
}

type Loader = Pick<HTMLImageElement, 'src' | 'naturalWidth'> & {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  decode?: () => Promise<void>;
  fetchPriority?: string;
};

/**
 * Loads the still of that size off screen, the next size down when it is missing, and calls
 * `done` with the decoded one's address (null: nothing over the small still). Returns a cancel.
 */
export function loadThumb(
  videoId: string,
  want: ThumbTier,
  done: (url: string | null) => void,
  opt: { first?: boolean; make?: () => Loader } = {}
): () => void {
  let live = true;
  const from = rank(want);
  let i = from;
  const finish = (url: string | null): void => {
    resolved.set(videoId, { want: from, url });
    if (live) done(url);
  };
  const step = (): void => {
    if (!live) return;
    if (i <= LOW) {
      finish(null);
      return;
    }
    const url = thumbUrl(videoId, TIERS[i].q);
    const img = opt.make ? opt.make() : (new Image() as unknown as Loader);
    const down = (): void => {
      i -= 1;
      step();
    };
    img.onload = () => {
      if (img.naturalWidth <= PLACEHOLDER_W) {
        down();
        return;
      }
      const ok = (): void => finish(url);
      if (img.decode) void img.decode().then(ok, ok);
      else ok();
    };
    img.onerror = down;
    img.fetchPriority = opt.first ? 'high' : 'low';
    img.src = url;
  };
  step();
  return () => {
    live = false;
  };
}
