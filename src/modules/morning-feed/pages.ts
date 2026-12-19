/**
 * Morning feed pages: one read-only page per (user, goal cell, seen date), shown on the watch home.
 * Pages are imported by scripts/morning-pages/import-page.ts; this module validates the page JSON
 * and reads rows. It never writes. Hidden pages (hidden_at set, see 009_pages_hidden.sql) are
 * withdrawn: every read here skips them. So are the pages of hidden cells (MORNING_HIDDEN_CELLS):
 * no reader here returns a hidden cell or its pages.
 */
import {
  type FeedCellDef,
  FeedValidationError,
  goalCellLabels,
  isFeedCell,
  isShownCell,
  kstDayString,
  selectBatchCards,
  shownFeedCells,
  selectWatchVerdicts,
  WATCH_SURFACE,
  type FeedCard,
  type FeedDb,
  type FeedVerdict,
} from '@/modules/morning-feed/feed';
import type { PersonaOwner } from '@/modules/morning-feed/brief-persona';
import { BRIEF_PERSONA_PAGE_LAG_DAYS } from '@/config/morning-cards';
import { MS_PER_DAY } from '@/utils/time-constants';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const youtubeThumbUrl = (id: string): string => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
/** A publish time as the YouTube API gives it. */
const PUBLISHED_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
/** listPages upper bound. */
export const PAGES_LIST_MAX = 60;
/**
 * Article format (decision 2026-11-22): the core is 1 to 2 paragraphs of 5 to 8 sentences in
 * all. One core item is one sentence and carries `para`; a page is in the article format when
 * any core item has `para`. A page without it is the earlier format (six core sentences).
 */
export const PAGE_PARAS = [1, 2] as const;
export const ARTICLE_CORE_MIN = 5;
export const ARTICLE_CORE_MAX = 8;
/** How a video relates to the headline (stored, not shown): only `support` counts as evidence. */
export const PAGE_VIDEO_ROLES = ['support', 'condition', 'other'] as const;
export type PagePara = (typeof PAGE_PARAS)[number];
export type PageVideoRole = (typeof PAGE_VIDEO_ROLES)[number];

export interface PageSource {
  video_id: string;
  /** Seconds into the video. */
  t: number;
}
export interface PageText {
  text: string;
  sources: PageSource[];
}
export interface PageCoreItem extends PageText {
  /** Article format only: the paragraph this sentence belongs to. */
  para?: PagePara;
}
export interface PageNoteSection {
  heading: string;
  paragraphs: PageText[];
}
export interface PageVideo {
  video_id: string;
  title: string;
  channel: string;
  useful_for: string;
  /** Article format: stored with the page, not drawn. */
  role?: PageVideoRole;
  /** When YouTube published the video (ISO, UTC); pages before 2026-11-25 may not have it. */
  published_at?: string;
  /** Length in whole seconds (YouTube contentDetails.duration); older pages may not have it. */
  duration_sec?: number;
}
/**
 * How a brief was made, counted by the runner (2026-12-02, the home's number picture). `seen` =
 * the videos its field's searches found (deduplicated), the source population (James).
 */
export interface PageFunnel {
  seen: number;
}
/** A count larger than any day's searches can give: a mistake, not a number to draw. */
export const FUNNEL_SEEN_MAX = 100_000;

export interface Page {
  domain: string;
  seen_date: string;
  headline: string;
  core: PageCoreItem[];
  note: PageNoteSection[];
  videos: PageVideo[];
  /** Absent on pages without the count (every page before 2026-12-02). */
  funnel?: PageFunnel;
}
export interface PageSummary {
  domain: string;
  seen_date: string;
  headline: string;
}
export interface HomePages {
  /** Shown cells in /watch/today order (shownFeedCells), so a reader without that route still has the list. */
  cells: FeedCellDef[];
  current: Page | null;
  lastDomain: string | null;
  others: PageSummary[];
  /** The user's goal (newest user context goal_text), or null when none is stored. */
  goal: string | null;
  /** "Today" as the server decided it (KST, or the account's virtual day on stg). */
  today: string;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function reqString(v: unknown, what: string): string {
  if (typeof v !== 'string' || v.trim() === '') {
    throw new FeedValidationError(`${what} must be a non-empty string`);
  }
  return v;
}

/** True when `s` is YYYY-MM-DD and names a real calendar date. */
export function isRealDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function validateSources(v: unknown, where: string, videoIds: Set<string>): PageSource[] {
  if (!Array.isArray(v)) throw new FeedValidationError(`${where}.sources must be an array`);
  return v.map((s, i) => {
    const w = `${where}.sources[${i}]`;
    if (!isObj(s)) throw new FeedValidationError(`${w} must be an object`);
    const id = s['video_id'];
    if (typeof id !== 'string' || !VIDEO_ID_RE.test(id)) {
      throw new FeedValidationError(`${w}.video_id must be an 11-character YouTube id`);
    }
    const t = s['t'];
    if (typeof t !== 'number' || !Number.isInteger(t) || t < 0) {
      throw new FeedValidationError(`${w}.t must be an integer >= 0 (seconds)`);
    }
    if (!videoIds.has(id)) {
      throw new FeedValidationError(`${w}.video_id ${id} is not listed in videos`);
    }
    return { video_id: id, t };
  });
}

function validateText(v: unknown, where: string, videoIds: Set<string>): PageText {
  if (!isObj(v)) throw new FeedValidationError(`${where} must be an object`);
  return {
    text: reqString(v['text'], `${where}.text`),
    sources: validateSources(v['sources'], where, videoIds),
  };
}

/** True when any core item carries `para`: the page is in the article format. */
export function isArticleCore(core: ReadonlyArray<{ para?: unknown }>): boolean {
  return core.some((c) => c.para !== undefined);
}

function isPagePara(v: unknown): v is PagePara {
  return (PAGE_PARAS as readonly unknown[]).includes(v);
}
function isPageVideoRole(v: unknown): v is PageVideoRole {
  return (PAGE_VIDEO_ROLES as readonly unknown[]).includes(v);
}

/**
 * Article format core: every item is one sentence with `para` and at least one source, 5 to 8
 * items. The earlier format never reaches this function.
 */
function validateArticleCore(rawCore: unknown[], texts: PageText[]): PageCoreItem[] {
  if (rawCore.length < ARTICLE_CORE_MIN || rawCore.length > ARTICLE_CORE_MAX) {
    throw new FeedValidationError(
      `core must have ${ARTICLE_CORE_MIN} to ${ARTICLE_CORE_MAX} items when para is used`
    );
  }
  return texts.map((c, i) => {
    const para = (rawCore[i] as Record<string, unknown>)['para'];
    if (!isPagePara(para)) {
      throw new FeedValidationError(`core[${i}].para must be ${PAGE_PARAS.join(' or ')}`);
    }
    if (c.sources.length === 0) {
      throw new FeedValidationError(`core[${i}].sources must have at least one source`);
    }
    return { text: c.text, sources: c.sources, para };
  });
}

/**
 * Validates page JSON (import file and API output share this shape).
 * @throws FeedValidationError with the failing path in the message.
 */
export function validatePage(input: unknown): Page {
  if (!isObj(input)) throw new FeedValidationError('page must be an object');
  const domain = input['domain'];
  if (!isFeedCell(domain)) throw new FeedValidationError('domain must be a goal cell label');
  const seen = input['seen_date'];
  if (!isRealDate(seen)) throw new FeedValidationError('seen_date must be a real YYYY-MM-DD date');
  const headline = reqString(input['headline'], 'headline');

  const rawVideos = input['videos'];
  if (!Array.isArray(rawVideos)) throw new FeedValidationError('videos must be an array');
  const videos: PageVideo[] = rawVideos.map((v, i) => {
    const w = `videos[${i}]`;
    if (!isObj(v)) throw new FeedValidationError(`${w} must be an object`);
    const id = v['video_id'];
    if (typeof id !== 'string' || !VIDEO_ID_RE.test(id)) {
      throw new FeedValidationError(`${w}.video_id must be an 11-character YouTube id`);
    }
    if (typeof v['title'] !== 'string')
      throw new FeedValidationError(`${w}.title must be a string`);
    if (typeof v['channel'] !== 'string') {
      throw new FeedValidationError(`${w}.channel must be a string`);
    }
    if (typeof v['useful_for'] !== 'string') {
      throw new FeedValidationError(`${w}.useful_for must be a string`);
    }
    const video: PageVideo = {
      video_id: id,
      title: v['title'],
      channel: v['channel'],
      useful_for: v['useful_for'],
    };
    const role = v['role'];
    if (role !== undefined) {
      if (!isPageVideoRole(role)) {
        throw new FeedValidationError(`${w}.role must be ${PAGE_VIDEO_ROLES.join(', ')}`);
      }
      video.role = role;
    }
    const published = v['published_at'];
    if (published !== undefined) {
      if (typeof published !== 'string' || !PUBLISHED_AT_RE.test(published)) {
        throw new FeedValidationError(`${w}.published_at must look like 2026-11-20T03:04:05Z`);
      }
      video.published_at = published;
    }
    const length = v['duration_sec'];
    if (length !== undefined) {
      if (typeof length !== 'number' || !Number.isInteger(length) || length <= 0) {
        throw new FeedValidationError(`${w}.duration_sec must be an integer > 0 (seconds)`);
      }
      video.duration_sec = length;
    }
    return video;
  });
  const videoIds = new Set(videos.map((v) => v.video_id));

  const rawCore = input['core'];
  if (!Array.isArray(rawCore) || rawCore.length === 0) {
    throw new FeedValidationError('core must be a non-empty array');
  }
  const texts = rawCore.map((c, i) => validateText(c, `core[${i}]`, videoIds));
  const core: PageCoreItem[] = isArticleCore(rawCore as Array<{ para?: unknown }>)
    ? validateArticleCore(rawCore, texts)
    : texts;

  const rawNote = input['note'];
  if (!Array.isArray(rawNote)) throw new FeedValidationError('note must be an array');
  const note: PageNoteSection[] = rawNote.map((n, i) => {
    const w = `note[${i}]`;
    if (!isObj(n)) throw new FeedValidationError(`${w} must be an object`);
    const heading = reqString(n['heading'], `${w}.heading`);
    const ps = n['paragraphs'];
    if (!Array.isArray(ps)) throw new FeedValidationError(`${w}.paragraphs must be an array`);
    return {
      heading,
      paragraphs: ps.map((p, j) => validateText(p, `${w}.paragraphs[${j}]`, videoIds)),
    };
  });

  const funnel = validateFunnel(input['funnel']);
  return { domain, seen_date: seen, headline, core, note, videos, ...(funnel ? { funnel } : {}) };
}

/** Optional `funnel`: { seen: whole number 1..FUNNEL_SEEN_MAX }; absent or null = none. */
export function validateFunnel(raw: unknown): PageFunnel | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw)) throw new FeedValidationError('funnel must be an object');
  const seen = raw['seen'];
  if (typeof seen !== 'number' || !Number.isInteger(seen) || seen < 1 || seen > FUNNEL_SEEN_MAX) {
    throw new FeedValidationError(`funnel.seen must be a whole number 1..${FUNNEL_SEEN_MAX}`);
  }
  return { seen };
}

interface PageRow {
  cell: string;
  seen_date: string;
  headline: string;
  core?: unknown;
  note?: unknown;
  videos?: unknown;
  funnel?: unknown;
}

function rowToPage(r: PageRow): Page {
  // a stored count that does not read as one is left out rather than failing the page
  let funnel: PageFunnel | undefined;
  try {
    funnel = validateFunnel(r.funnel);
  } catch {
    funnel = undefined;
  }
  return {
    domain: r.cell,
    seen_date: String(r.seen_date),
    headline: r.headline,
    core: (r.core ?? []) as PageCoreItem[],
    note: (r.note ?? []) as PageNoteSection[],
    videos: (r.videos ?? []) as PageVideo[],
    ...(funnel ? { funnel } : {}),
  };
}

/**
 * Brief events that say the user chose a domain (not headline_view: the home records that for
 * whatever it shows, so it would only repeat itself). Used for the home's lastDomain.
 */
export const HOME_DOMAIN_EVENT_KINDS: readonly string[] = [
  'headline_select',
  'field_switch',
  'other_field_select',
  'read_depth',
  'sentence_tap',
  'sheet_open',
  'past_open',
];

const PAGE_COLUMNS = `p.cell, to_char(p.seen_date, 'YYYY-MM-DD') AS seen_date, p.headline, p.core, p.note, p.videos, p.funnel`;

/** Whole days from `from` to `to` (YYYY-MM-DD); negative when `from` is the later one. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/**
 * Watch home (decision 2026-11-14): `lastDomain` is the domain of the user's most recent watch
 * judgment or brief reading event (HOME_DOMAIN_EVENT_KINDS, 2026-11-30) (not the newest batch: batches can be created ahead of time, and a batch made earlier
 * does not move when it is watched). `current` is that domain's newest page; when it has none, the
 * newest page of any domain (newest seen date, then goal cell order). So a user with at least one
 * page always gets the new home; `current` is null only when there is no page at all. `others` is
 * the newest page of every other domain, headline and date only, goal cell order. "Today" is the
 * KST day containing `now`; pages after it are not shown. `ownerId` (default: the user) is whose
 * pages are read; lastDomain and goal always belong to `userId`.
 */
export async function readHomePages(
  db: FeedDb,
  userId: string,
  now: Date = new Date(),
  ownerId: string = userId,
  personas: readonly PersonaOwner[] = []
): Promise<HomePages> {
  if (!userId) throw new FeedValidationError('user_id required');
  const today = kstDayString(now);
  // the domain acted on last: a watch judgment or a brief reading event, whichever is newer
  // (2026-11-30: reading the 기술 brief and reloading went back to a 5-day-old 건강 judgment)
  const last = await db.$queryRawUnsafe<Array<{ cell: string }>>(
    `SELECT x.cell FROM (
       (SELECT j.cell, j.created_at FROM public.morning_card_judgments j
         WHERE j.user_id = $1::uuid AND j.surface = $2 AND j.canceled_at IS NULL
           AND j.cell = ANY($3::text[])
         ORDER BY j.created_at DESC LIMIT 1)
       UNION ALL
       (SELECT e.cell, e.created_at FROM public.morning_usage_events e
         WHERE e.user_id = $1::uuid AND e.kind = ANY($4::text[]) AND e.cell = ANY($3::text[])
         ORDER BY e.created_at DESC LIMIT 1)
     ) x ORDER BY x.created_at DESC LIMIT 1`,
    userId,
    WATCH_SURFACE,
    goalCellLabels(),
    HOME_DOMAIN_EVENT_KINDS
  );
  const lastDomain = last[0] && isShownCell(last[0].cell) ? last[0].cell : null;

  const newest = await db.$queryRawUnsafe<PageRow[]>(
    `SELECT DISTINCT ON (p.cell) ${PAGE_COLUMNS}
       FROM public.morning_pages p
      WHERE p.user_id = $1::uuid AND p.seen_date <= $2::date AND p.cell = ANY($3::text[])
        AND p.hidden_at IS NULL
      ORDER BY p.cell, p.seen_date DESC`,
    ownerId,
    today,
    goalCellLabels()
  );
  const byCell = new Map(newest.map((r) => [r.cell, r]));
  for (const persona of personas) {
    // brief persona (2026-11-30): in its cells the persona owner's newest page stands in for the
    // shared one, so the home names the brief GET /pages reads. 2026-12-19: also when it is up to
    // BRIEF_PERSONA_PAGE_LAG_DAYS older, so a persona never shows the shared article of the day
    // while its own is still being written.
    const theirs = await db.$queryRawUnsafe<PageRow[]>(
      `SELECT DISTINCT ON (p.cell) ${PAGE_COLUMNS}
         FROM public.morning_pages p
        WHERE p.user_id = $1::uuid AND p.seen_date <= $2::date AND p.cell = ANY($3::text[])
          AND p.hidden_at IS NULL
        ORDER BY p.cell, p.seen_date DESC`,
      persona.ownerId,
      today,
      goalCellLabels().filter((c) => persona.cells.includes(c))
    );
    for (const r of theirs) {
      const shared = byCell.get(r.cell);
      if (
        !shared ||
        daysBetween(String(r.seen_date), String(shared.seen_date)) <= BRIEF_PERSONA_PAGE_LAG_DAYS
      ) {
        byCell.set(r.cell, r);
      }
    }
  }
  const cells = shownFeedCells();
  const order = goalCellLabels();
  // fallback: newest seen date; equal dates keep goal cell order
  const newestAny = order
    .map((label) => byCell.get(label))
    .filter((r): r is PageRow => !!r)
    .reduce<PageRow | undefined>(
      (best, r) => (!best || String(r.seen_date) > String(best.seen_date) ? r : best),
      undefined
    );
  const currentRow = (lastDomain ? byCell.get(lastDomain) : undefined) ?? newestAny;
  const others: PageSummary[] = [];
  for (const label of order) {
    if (currentRow && label === currentRow.cell) continue;
    const r = byCell.get(label);
    if (r) others.push({ domain: r.cell, seen_date: String(r.seen_date), headline: r.headline });
  }
  return {
    cells,
    current: currentRow ? rowToPage(currentRow) : null,
    lastDomain,
    others,
    goal: await readGoal(db, userId),
    today,
  };
}

/**
 * The user's goal (decision 2026-11-14): the newest user context node's goal_text. That is where
 * the watch screen's goal lives (the mandala's center goal belongs to the main app and is not
 * read here). null when the user has none.
 */
async function readGoal(db: FeedDb, userId: string): Promise<string | null> {
  const rows = await db.$queryRawUnsafe<Array<{ goal: string | null }>>(
    `SELECT n.properties->>'goal_text' AS goal FROM ontology.nodes n
      WHERE n.user_id = $1::uuid AND n.type = 'user_context'
      ORDER BY n.updated_at DESC LIMIT 1`,
    userId
  );
  const g = rows[0]?.goal?.trim();
  return g ? g : null;
}

/**
 * One page by key, or null. A page dated after today (KST) is not shown yet: pages can be
 * imported the night before (decision 2026-11-14), so every reader stops at today. A hidden
 * cell's page is null too.
 */
export async function readPage(
  db: FeedDb,
  userId: string,
  cell: string,
  date: string,
  now: Date = new Date(),
  ownerId: string = userId
): Promise<Page | null> {
  if (!userId) throw new FeedValidationError('user_id required');
  if (!isFeedCell(cell)) throw new FeedValidationError('unknown cell');
  if (!isRealDate(date)) throw new FeedValidationError('invalid date');
  if (!isShownCell(cell)) return null;
  const rows = await db.$queryRawUnsafe<PageRow[]>(
    `SELECT ${PAGE_COLUMNS} FROM public.morning_pages p
      WHERE p.user_id = $1::uuid AND p.cell = $2 AND p.seen_date = $3::date
        AND p.seen_date <= $4::date AND p.hidden_at IS NULL`,
    ownerId,
    cell,
    date,
    kstDayString(now)
  );
  return rows[0] ? rowToPage(rows[0]) : null;
}

/** Pages of one domain up to today (KST), newest first, at most PAGES_LIST_MAX; none for a hidden cell. */
export async function listPages(
  db: FeedDb,
  userId: string,
  cell: string,
  now: Date = new Date(),
  ownerId: string = userId,
  personaOwnerId: string | null = null
): Promise<Array<{ seen_date: string; headline: string }>> {
  if (!userId) throw new FeedValidationError('user_id required');
  if (!isFeedCell(cell)) throw new FeedValidationError('unknown cell');
  if (!isShownCell(cell)) return [];
  const read = (owner: string): Promise<PageRow[]> =>
    db.$queryRawUnsafe<PageRow[]>(
      `SELECT to_char(p.seen_date, 'YYYY-MM-DD') AS seen_date, p.headline
         FROM public.morning_pages p
        WHERE p.user_id = $1::uuid AND p.cell = $2 AND p.seen_date <= $4::date
          AND p.hidden_at IS NULL
        ORDER BY p.seen_date DESC LIMIT $3`,
      owner,
      cell,
      PAGES_LIST_MAX,
      kstDayString(now)
    );
  const rows = await read(ownerId);
  const out = rows.map((r) => ({ seen_date: String(r.seen_date), headline: r.headline }));
  if (!personaOwnerId || personaOwnerId === ownerId) return out;
  // brief persona (2026-11-30): a day the persona owner has a page for is its page (as GET /pages
  // reads it); the other days stay the shared owner's
  const byDate = new Map(out.map((r) => [r.seen_date, r]));
  for (const r of await read(personaOwnerId)) {
    byDate.set(String(r.seen_date), { seen_date: String(r.seen_date), headline: r.headline });
  }
  return [...byDate.values()]
    .sort((a, b) => (a.seen_date < b.seen_date ? 1 : a.seen_date > b.seen_date ? -1 : 0))
    .slice(0, PAGES_LIST_MAX);
}

export interface PageCards {
  /** The page's videos as watch-screen cards, in the page's list order. */
  items: FeedCard[];
  /** This user's latest live watch verdict per video; unanswered videos are absent. */
  judged: Record<string, FeedVerdict>;
}

/**
 * GET /pages/cards (decision 2026-11-14, page -> watch screen): the cards of one page's videos,
 * read the same way as a daily batch (video_pool + card info + reason) plus the existing verdicts.
 * A video missing from video_pool still gets a card from the page's own title and channel. Read only;
 * null when the page does not exist.
 */
export async function readPageCards(
  db: FeedDb,
  userId: string,
  cell: string,
  date: string,
  now: Date = new Date(),
  ownerId: string = userId
): Promise<PageCards | null> {
  // the page belongs to the owner; selectBatchCards is not per user (video_pool + annotations);
  // verdicts are the viewer's own (empty for a participant who judged nothing)
  const page = await readPage(db, ownerId, cell, date, now);
  if (!page) return null;
  const ids = page.videos.map((v) => v.video_id);
  const [cards, judged] = await Promise.all([
    selectBatchCards(db, ids, cell),
    selectWatchVerdicts(db, userId, ids),
  ]);
  const byId = new Map(cards.map((c) => [c.video_id, c]));
  const withThumb = (c: FeedCard | undefined): FeedCard | undefined =>
    c && { ...c, thumbnail_url: c.thumbnail_url ?? youtubeThumbUrl(c.video_id) };
  const items = page.videos.map(
    (v): FeedCard =>
      withThumb(byId.get(v.video_id)) ?? {
        video_id: v.video_id,
        title: v.title,
        channel: v.channel,
        published_at: v.published_at ?? '',
        duration: v.duration_sec ?? 0,
        view_count: null,
        // YouTube's own, as on the brief page: the immersive background colour is read from it
        thumbnail_url: youtubeThumbUrl(v.video_id),
        cell,
        focus: [],
        why: '',
      }
  );
  return { items, judged };
}
