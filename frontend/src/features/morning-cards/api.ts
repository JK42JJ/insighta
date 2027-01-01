/**
 * Morning cards API client (PRD #1788). Mirrors /api/v1/morning-cards routes.
 * Kept out of the shared api-client monolith; uses the same Supabase session token.
 */
import { supabase } from '@/shared/integrations/supabase/client';
import { dropEarly, takeEarlyHome, takeEarlyPage } from '@/features/morning-cards/early-read';

export const MORNING_CARD_DOMAIN_KEYS = [
  'work_practice',
  'startup_gov_support',
  'ai_tools',
] as const;
export type MorningCardDomainKey = (typeof MORNING_CARD_DOMAIN_KEYS)[number];

export type MorningCardVerdict = 'useful' | 'skip';

export const MORNING_CARD_REASON_TAGS = [
  'off-topic',
  'outdated',
  'promotional',
  'repetitive',
  'generic',
  'low-quality',
] as const;
export type MorningCardReasonTag = (typeof MORNING_CARD_REASON_TAGS)[number];

export interface MorningCardDto {
  video_id: string;
  title: string;
  channel_name: string | null;
  /** ISO string, or null when unknown. */
  published_at: string | null;
  thumbnail_url: string | null;
  reason: string;
}

export interface MorningCardsResponse {
  domain: MorningCardDomainKey;
  cards: MorningCardDto[];
  /** True when fewer in-window cards exist than expected; never padded. */
  shortage: boolean;
}

export interface MorningCardReviewItem extends MorningCardDto {
  position: number;
  verdict: MorningCardVerdict | null;
  reason_tags: MorningCardReasonTag[];
}

export interface MorningCardsReviewResponse {
  domain: MorningCardDomainKey;
  items: MorningCardReviewItem[];
  shortage: boolean;
}

/** The only fields a judgment POST carries. */
export interface JudgmentInput {
  video_id: string;
  domain: MorningCardDomainKey;
  verdict: MorningCardVerdict;
  shown_position: number;
}

const VITE_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const API_BASE_URL = VITE_API_URL.endsWith('/api') ? VITE_API_URL.slice(0, -4) : VITE_API_URL;
const MORNING_CARDS_PATH = '/api/v1/morning-cards';
const MORNING_FEED_PATH = '/api/v1/morning-feed';

export class MorningCardsApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'MorningCardsApiError';
  }
}

async function call<T>(
  path: string,
  init: RequestInit = {},
  base: string = MORNING_CARDS_PATH
): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;
  const res = await fetch(`${API_BASE_URL}${base}${path}`, { ...init, headers });
  if (!res.ok) {
    throw new MorningCardsApiError(`Morning cards request failed: ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export async function fetchMorningCards(
  domain: MorningCardDomainKey
): Promise<MorningCardsResponse> {
  const res = await call<{ data: MorningCardsResponse }>(`/?domain=${encodeURIComponent(domain)}`);
  return res.data;
}

/** Saves one judgment. Body is built field by field so nothing extra is sent. */
export async function postJudgment(input: JudgmentInput): Promise<void> {
  await call<unknown>('/judgments', {
    method: 'POST',
    body: JSON.stringify({
      video_id: input.video_id,
      domain: input.domain,
      verdict: input.verdict,
      shown_position: input.shown_position,
    }),
  });
}

/** Cancels the caller's latest judgment (the row is kept and marked cancelled server-side). */
export async function undoLastJudgment(): Promise<void> {
  await call<unknown>('/judgments/last', { method: 'DELETE' });
}

/** Fixture screen only: the server answers 2xx and writes nothing. */
export async function postFixtureJudgment(input: {
  verdict: MorningCardVerdict;
  shown_position: number;
}): Promise<void> {
  await call<unknown>('/fixture-sink', { method: 'POST', body: JSON.stringify(input) });
}

/** Fixture screen only: pretend undo, nothing is written. */
export async function undoFixtureJudgment(): Promise<void> {
  await call<unknown>('/fixture-sink', { method: 'DELETE', body: JSON.stringify({}) });
}

/** Server flag status. Answers 200 even when the flag is off. */
export async function fetchMorningCardsStatus(): Promise<{ enabled: boolean }> {
  const res = await call<{ data: { enabled: boolean } }>('/status');
  return { enabled: res.data.enabled === true };
}

export async function fetchMorningCardsReview(
  domain: MorningCardDomainKey
): Promise<MorningCardsReviewResponse> {
  const res = await call<{ data: MorningCardsReviewResponse }>(
    `/review?domain=${encodeURIComponent(domain)}`
  );
  return res.data;
}

export async function patchReasonTags(input: {
  video_id: string;
  domain: MorningCardDomainKey;
  reason_tags: MorningCardReasonTag[];
}): Promise<void> {
  await call<unknown>('/judgments/reason-tags', {
    method: 'PATCH',
    body: JSON.stringify({
      video_id: input.video_id,
      domain: input.domain,
      reason_tags: input.reason_tags,
    }),
  });
}

/** Morning feed (오늘의 픽): the cards per cell, the judgment write and the undo. */
export interface FeedApiCard {
  video_id: string;
  title: string;
  channel: string | null;
  published_at: string;
  duration: number;
  view_count: number | null;
  thumbnail_url: string | null;
  cell: string;
  focus: string[];
  why: string;
  /** Optional facts about the video; every field may be missing. */
  info?: FeedApiCardInfo;
  /** Watch batch only: immersive-playback background from the thumbnail ('#rrggbb'); null = not computed. */
  ambient?: string | null;
}
export interface FeedApiCardInfo {
  one_liner?: string;
  /** Reason lines joined by \n. */
  reason?: string;
  /** BCP-47-ish language code, e.g. 'ko', 'en'. */
  audio_language?: string;
  link_count?: number;
  chapters?: { sec: number; title: string }[];
}
export interface FeedApiCell {
  label: string;
  short: string;
  dom: number;
}

export interface FeedApiResponse {
  cells: FeedApiCell[];
  cards: FeedApiCard[];
  /** Watch screen: videos per day for the chosen cell, decided by the server. */
  watch_daily?: number;
  /** Watch screen: distinct videos judged today (KST) per cell label. Missing on older servers. */
  watch_today?: Record<string, number>;
}

export async function fetchMorningFeed(): Promise<FeedApiResponse> {
  const res = await call<{ data: FeedApiResponse }>('/', {}, MORNING_FEED_PATH);
  return res.data;
}

/** Judgment surface of the watch screen; the swipe deck sends none (stored NULL). */
export type FeedJudgmentSurface = 'watch';

export async function postFeedJudgment(input: {
  video_id: string;
  cell: string;
  verdict: MorningCardVerdict | 'pass';
  shown_position: number;
  surface?: FeedJudgmentSurface;
}): Promise<void> {
  // field by field: the deck's body keeps exactly its four fields
  const body: Record<string, string | number> = {
    video_id: input.video_id,
    cell: input.cell,
    verdict: input.verdict,
    shown_position: input.shown_position,
  };
  if (input.surface !== undefined) body.surface = input.surface;
  await call<unknown>(
    '/judgments',
    { method: 'POST', body: JSON.stringify(body) },
    MORNING_FEED_PATH
  );
}

export async function undoFeedJudgment(): Promise<void> {
  await call<unknown>(
    '/judgments/last',
    { method: 'DELETE', body: JSON.stringify({}) },
    MORNING_FEED_PATH
  );
}

export interface WatchProgressBody {
  video_id: string;
  /** Whole seconds actually played so far (cumulative for this card view). */
  watched_seconds: number;
  /** Whole seconds: where the playhead is. */
  last_position: number;
}

/** Fire-and-forget progress write. Never throws: the screen must not depend on it. */
export async function postWatchProgress(body: WatchProgressBody): Promise<void> {
  try {
    await call<unknown>(
      '/watch',
      {
        method: 'POST',
        keepalive: true,
        body: JSON.stringify({
          video_id: body.video_id,
          watched_seconds: body.watched_seconds,
          last_position: body.last_position,
        }),
      },
      MORNING_FEED_PATH
    );
  } catch {
    /* progress is best effort */
  }
}

export type InsightVerdict = 'useful' | 'skip' | 'pass';
export interface InsightOrderItem {
  video_id: string;
  title: string;
  verdict: InsightVerdict;
  cell: string;
  duration_seconds: number;
  watched_seconds: number | null;
  at: string;
}
export interface InsightByCell {
  cell: string;
  count: number;
  watched_seconds: number | null;
}
export interface InsightData {
  date_kst: string;
  /** Watch screen insight only: the size of today's batch of the goal. */
  received?: number;
  reacted: number;
  liked: number;
  disliked: number;
  passed: number;
  watched_seconds_total: number | null;
  has_watch_data: boolean;
  by_cell: InsightByCell[];
  order: InsightOrderItem[];
}
export interface InsightResponse {
  status: 'ok';
  data: InsightData;
}

/** Watch screen "이전 주제": per goal cell, its latest earlier KST day and that day's video count. */
export interface FeedHistoryItem {
  cell: string;
  /** KST day, 'YYYY-MM-DD'. */
  day: string;
  count: number;
}

/** Newest first, at most 5 rows (decided by the server). */
export async function fetchMorningFeedHistory(): Promise<FeedHistoryItem[]> {
  const res = await call<{ status: 'ok'; data: FeedHistoryItem[] }>(
    '/history',
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** A source of a page sentence: the video and the second in it. */
export interface PageSource {
  video_id: string;
  t: number;
}

/** One "page" (한 장): what a domain's videos of one day were about. Imported, read only. */
export interface MorningPage {
  domain: string;
  seen_date: string;
  headline: string;
  /**
   * Article format (2026-11-22): one item is one sentence and carries `para` (paragraph 1 or 2);
   * a page is in that format when any item has `para`. Without it: the earlier core sentences.
   */
  core: Array<{ text: string; sources: PageSource[]; para?: 1 | 2 }>;
  note: Array<{ heading: string; paragraphs: Array<{ text: string; sources: PageSource[] }> }>;
  /** `role` (article format) is stored with the page and not drawn. */
  videos: Array<{
    video_id: string;
    title: string;
    channel: string;
    useful_for: string;
    role?: 'support' | 'condition' | 'other';
    /** The video's length (YouTube contentDetails.duration); pages before 2026-11-26 have none. */
    duration_sec?: number;
  }>;
  /** Single page read only (GET /pages): this viewer's answer on the brief, or null. */
  feedback?: BriefFeedbackValue | null;
  /**
   * How the brief was made, as counted by the runner (2026-12-02, the home's number picture):
   * `seen` = videos looked at for it. Absent on briefs without the count.
   */
  funnel?: { seen: number } | null;
}

export type BriefFeedbackValue = 'useful' | 'not_useful';

export interface MorningPageSummary {
  domain: string;
  seen_date: string;
  headline: string;
}

/** Daily home: the last watched domain's newest page, and the newest headline of the others. */
export interface MorningHomePages {
  current: MorningPage | null;
  lastDomain: string | null;
  others: MorningPageSummary[];
  /** The user's goal (user context), or null. */
  goal?: string | null;
  /** "Today" as the server decided it (KST, or the account's virtual day on stg). */
  today?: string;
  /** Goal cells, same shape and order as /watch/today `cells` (readable without that route). */
  cells?: FeedApiCell[];
  /** True for accounts that keep the experiment UI (video batches, viewing order). */
  experiment?: boolean;
}

/** The sign-in the next request goes out with. */
async function tokenNow(): Promise<string | undefined> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token;
}

export async function fetchMorningPagesHome(): Promise<MorningHomePages> {
  // asked for by index.html before this code arrived: taken once
  const early = await takeEarlyHome<{ data: MorningHomePages }>(await tokenNow());
  if (early) return early.data;
  // a later read of the home (another persona, another day): what was asked early is not its
  dropEarly();
  const res = await call<{ status: 'ok'; data: MorningHomePages }>(
    '/pages/home',
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** One wall video's public YouTube metadata (as stored with the brief page). */
export interface LandingWallItem {
  title: string;
  channel: string;
}

/** GET /morning-feed/public/wall: the landing wall's video ids (public, no sign-in). */
export interface LandingWall {
  /** The shown domains (goal cell labels, hidden ones left out) in cell order; the landing lists them. */
  cells?: string[];
  date: string | null;
  highlight: string[];
  others: string[];
  items: Record<string, LandingWallItem>;
}

/** The landing wall. Public: no session token is sent. */
export async function fetchLandingWall(signal?: AbortSignal): Promise<LandingWall> {
  const res = await fetch(`${API_BASE_URL}${MORNING_FEED_PATH}/public/wall`, { signal });
  if (!res.ok) {
    throw new MorningCardsApiError(`Landing wall request failed: ${res.status}`, res.status);
  }
  const body = (await res.json()) as { data: LandingWall };
  return body.data;
}

/** The page of one domain and seen date, or null. */
export async function fetchMorningPage(cell: string, date: string): Promise<MorningPage | null> {
  const early = await takeEarlyPage<{ data: MorningPage | null }>(await tokenNow(), cell, date);
  if (early) return early.data;
  const q = '?cell=' + encodeURIComponent(cell) + '&date=' + encodeURIComponent(date);
  const res = await call<{ status: 'ok'; data: MorningPage | null }>(
    '/pages' + q,
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** A page's videos as watch-screen cards, page order, with this user's existing verdicts. */
export interface PageCardsDto {
  items: FeedApiCard[];
  judged: Record<string, InsightVerdict>;
}

export async function fetchMorningPageCards(
  cell: string,
  date: string
): Promise<PageCardsDto | null> {
  const q = '?cell=' + encodeURIComponent(cell) + '&date=' + encodeURIComponent(date);
  const res = await call<{ status: 'ok'; data: PageCardsDto | null }>(
    '/pages/cards' + q,
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Virtual today for repeat tests (stg, allow-listed account only; 404 for anyone else). */
export interface TestClockDto {
  enabled: boolean;
  /** Virtual day 'YYYY-MM-DD', or null when the real day is used. */
  day: string | null;
  real: string;
}

/** null when the account may not use it (404). */
export async function fetchTestClock(): Promise<TestClockDto | null> {
  try {
    const res = await call<{ status: 'ok'; data: TestClockDto }>(
      '/test-clock',
      {},
      MORNING_FEED_PATH
    );
    return res.data;
  } catch (e) {
    if (e instanceof MorningCardsApiError && e.statusCode === 404) return null;
    throw e;
  }
}

export async function postTestClock(action: 'next' | 'reset'): Promise<TestClockDto> {
  const res = await call<{ status: 'ok'; data: TestClockDto }>(
    '/test-clock',
    { method: 'POST', body: JSON.stringify({ action }) },
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Past pages of one domain, newest first (seen date and headline). */
export async function fetchMorningPageList(
  cell: string
): Promise<Array<{ seen_date: string; headline: string }>> {
  const res = await call<{ status: 'ok'; data: Array<{ seen_date: string; headline: string }> }>(
    '/pages/list?cell=' + encodeURIComponent(cell),
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Today's summary; with `cell` only that cell's (goal's) judgments are counted. */
export async function fetchMorningFeedInsight(cell?: string): Promise<InsightData> {
  const query = cell === undefined ? '' : '?cell=' + encodeURIComponent(cell);
  const res = await call<InsightResponse>('/insight' + query, {}, MORNING_FEED_PATH);
  return res.data;
}

/** Watch screen chips: one goal's state today (GET /morning-feed/watch/today). */
export interface WatchTodayCellDto {
  /** Videos in today's batch; null = no batch yet today. */
  issued: number | null;
  /** Batch videos answered on the watch screen. */
  judged: number;
  /** Videos a new batch would get (0..daily); 0 once today's batch exists. */
  available: number;
}

export interface WatchTodayDto {
  /** KST day, 'YYYY-MM-DD'. */
  day: string;
  daily: number;
  cells: FeedApiCell[];
  /** Per goal cell label (8). */
  today: Record<string, WatchTodayCellDto>;
}

export async function fetchWatchToday(): Promise<WatchTodayDto> {
  const res = await call<{ status: 'ok'; data: WatchTodayDto }>(
    '/watch/today',
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Today's batch of one goal, in batch order; created by the server on the first call of the day. */
export interface WatchBatchDto {
  cell: string;
  day: string;
  items: FeedApiCard[];
  /** Watch-screen verdict per batch video already answered. */
  judged: Record<string, InsightVerdict>;
}

export async function postWatchBatch(cell: string): Promise<WatchBatchDto> {
  const res = await call<{ status: 'ok'; data: WatchBatchDto }>(
    '/watch/batch',
    { method: 'POST', body: JSON.stringify({ cell }) },
    MORNING_FEED_PATH
  );
  return res.data;
}

/** 04 인사이트 of the watch screen: today's batch of the goal only (deck judgments excluded). */
export async function fetchWatchInsight(cell: string): Promise<InsightData> {
  const res = await call<InsightResponse>(
    '/watch/insight?cell=' + encodeURIComponent(cell),
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Saves (or changes) the viewer's answer on one brief; resolves with the saved row. */
export async function postBriefFeedback(input: {
  cell: string;
  date: string;
  value: BriefFeedbackValue;
}): Promise<{ cell: string; seen_date: string; value: BriefFeedbackValue }> {
  const res = await call<{
    status: 'ok';
    data: { cell: string; seen_date: string; value: BriefFeedbackValue };
  }>(
    '/pages/feedback',
    {
      method: 'POST',
      body: JSON.stringify({ cell: input.cell, date: input.date, value: input.value }),
    },
    MORNING_FEED_PATH
  );
  return res.data;
}

/** The reader's saved headlines (home bookmark, 2026-12-04): (cell, date) pairs, newest first. */
export async function fetchHeadlineSaves(): Promise<Array<{ cell: string; seen_date: string }>> {
  const res = await call<{ status: 'ok'; data: Array<{ cell: string; seen_date: string }> }>(
    '/pages/saves',
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Saves (on) or unsaves (off) one brief's headline for the reader. */
export async function postHeadlineSave(input: {
  cell: string;
  date: string;
  on: boolean;
}): Promise<void> {
  await call<{ status: 'ok' }>(
    '/pages/save',
    {
      method: 'POST',
      body: JSON.stringify({ cell: input.cell, date: input.date, on: input.on }),
    },
    MORNING_FEED_PATH
  );
}

/** Same list as the server's USAGE_EVENT_KINDS (src/modules/morning-feed/brief-usage.ts). */
export type UsageEventKind =
  | 'home_open'
  | 'brief_open'
  | 'evidence_open'
  | 'video_reaction'
  // a source's sheet over the article (2026-11-25): opened (value = body/note), whole seconds its
  // video played, gone to the full video screen, closed (value = how)
  | 'source_sheet_open'
  | 'source_sheet_watch'
  | 'source_sheet_full'
  | 'source_sheet_close'
  // landing page (2026-11-24): kept in the visitor's tab, sent after sign-in with login_done
  | 'landing_open'
  // landing v4 (2026-11-24): dot reached (value s1..s6) and the scene-5 source tap
  | 'landing_scene'
  // 2026-11-25: one landing gesture (direction, result, distance, speed)
  | 'landing_swipe'
  | 'source_click'
  | 'landing_scroll_step3'
  | 'start_click'
  | 'add_click'
  | 'login_done'
  // brief persona chosen in the account sheet (2026-11-30): value = the new persona
  | 'persona_change';

/** How a POST /events ended: 'refused' = the server will never take it, 'failed' = try again later. */
export type FeedEventResult = 'sent' | 'refused' | 'failed' | 'signed_out';
/** Client errors that a later try can pass. */
const RETRY_STATUS: ReadonlySet<number> = new Set([401, 403, 404, 408, 429]);

/** One event to POST /events. Never throws. `keepalive`: the request outlives the page. */
export async function sendFeedEvent(
  body: Record<string, string | number>,
  forUser?: string
): Promise<FeedEventResult> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    // an event kept from an earlier sign-in is not sent as somebody else
    if (forUser !== undefined && session?.user?.id !== forUser) return 'signed_out';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;
    // 204 has no body, so this does not go through call() (which parses JSON)
    const res = await fetch(`${API_BASE_URL}${MORNING_FEED_PATH}/events`, {
      method: 'POST',
      keepalive: true,
      headers,
      body: JSON.stringify(body),
    });
    if (res.ok) return 'sent';
    return res.status >= 400 && res.status < 500 && !RETRY_STATUS.has(res.status)
      ? 'refused'
      : 'failed';
  } catch {
    return 'failed';
  }
}

/** Fire-and-forget usage event. Never throws: the screen must not depend on it. */
export async function postUsageEvent(input: {
  kind: UsageEventKind;
  cell?: string;
  date?: string;
  video_id?: string;
  value?: string;
}): Promise<void> {
  const body: Record<string, string> = { kind: input.kind };
  if (input.cell !== undefined) body.cell = input.cell;
  if (input.date !== undefined) body.date = input.date;
  if (input.video_id !== undefined) body.video_id = input.video_id;
  if (input.value !== undefined) body.value = input.value;
  await sendFeedEvent(body);
}

/** The personas every server has (src/config/morning-cards.ts); general = no row. */
export const BRIEF_PERSONAS = ['general', 'independent', 'company'] as const;
/**
 * A persona id. The list is the server's data (GET /persona options, 2026-12-18): the three above
 * and whatever the server has configured.
 */
export type BriefPersona = string;

/** One persona as the account sheet draws it. */
export interface BriefPersonaOption {
  value: BriefPersona;
  label: string;
  description: string;
  /**
   * The names this persona gives the goal cells (cell label -> name shown), when it reads its own
   * sub-topics in their places (2026-12-19). A cell without a name keeps the field's own.
   */
  cells?: Record<string, string>;
}

/** GET /morning-feed/persona: the reader's brief persona and whether the setting is offered. */
export interface BriefPersonaDto {
  persona: BriefPersona;
  offered: boolean;
  /** What the reader can choose, general first. Absent from an older server and from PUT. */
  options?: BriefPersonaOption[];
  /** What the sheet needs to add a persona of the reader's own (2026-12-18). Absent as above. */
  custom?: BriefPersonaCustomDto;
}

/** A persona the reader added: per goal cell, the base persona whose brief is read there. */
export interface BriefUserPersona {
  value: BriefPersona;
  label: string;
  sources: Record<string, BriefPersona>;
}

export interface BriefPersonaCustomDto {
  /** How many a reader may add. */
  max: number;
  label_max: number;
  /** The goal cells, in order. */
  cells: string[];
  /** The base personas a cell can read from, general first. */
  sources: BriefPersonaOption[];
  own: BriefUserPersona[];
}

/** POST /morning-feed/persona/custom; 400 = invalid, 409 = at the limit. */
export async function postBriefUserPersona(
  label: string,
  sources: Record<string, BriefPersona>
): Promise<{ option: BriefPersonaOption; own: BriefUserPersona }> {
  const res = await call<{
    status: 'ok';
    data: { option: BriefPersonaOption; own: BriefUserPersona };
  }>(
    '/persona/custom',
    { method: 'POST', body: JSON.stringify({ label, sources }) },
    MORNING_FEED_PATH
  );
  return res.data;
}

/** DELETE /morning-feed/persona/custom/:value; 404 = not one of the reader's. */
export async function deleteBriefUserPersona(value: BriefPersona): Promise<void> {
  await call<{ status: 'ok' }>(
    '/persona/custom/' + encodeURIComponent(value),
    { method: 'DELETE' },
    MORNING_FEED_PATH
  );
}

export async function fetchBriefPersona(): Promise<BriefPersonaDto> {
  const res = await call<{ status: 'ok'; data: BriefPersonaDto }>(
    '/persona',
    {},
    MORNING_FEED_PATH
  );
  return res.data;
}

/** PUT /morning-feed/persona; resolves with what was stored. 404 = not offered to this account. */
export async function putBriefPersona(persona: BriefPersona): Promise<BriefPersonaDto> {
  const res = await call<{ status: 'ok'; data: BriefPersonaDto }>(
    '/persona',
    { method: 'PUT', body: JSON.stringify({ persona }) },
    MORNING_FEED_PATH
  );
  return res.data;
}

/** Where in the app a comment was sent from. */
export interface AppFeedbackWhere {
  /** Screen name ('home', 'page', 'past', ...). */
  screen: string;
  /** The goal cell label on screen. */
  cell?: string;
  /** Seen date of the brief on screen ('YYYY-MM-DD'); with `cell` it names the brief. */
  date?: string;
}

/**
 * One comment from the account sheet ('menu') or under a brief ('brief'); rejects when it was not
 * saved. `replay_url` is sent only when a session recording is running.
 */
export async function postAppFeedback(
  input: {
    kind: 'menu' | 'brief';
    body: string;
    path: string;
    replayUrl: string | null;
  } & AppFeedbackWhere
): Promise<void> {
  const body: Record<string, string> = {
    kind: input.kind,
    body: input.body,
    screen: input.screen,
    path: input.path,
  };
  if (input.cell !== undefined) body.cell = input.cell;
  if (input.date !== undefined) body.date = input.date;
  if (input.replayUrl !== null) body.replay_url = input.replayUrl;
  await call<unknown>(
    '/app-feedback',
    { method: 'POST', body: JSON.stringify(body) },
    MORNING_FEED_PATH
  );
}
