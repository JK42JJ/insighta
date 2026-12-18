import type { FeedApiCell, MorningHomePages, MorningPage } from '@/features/morning-cards/api';
import type { BriefPersonaResult } from '@/features/morning-feed/brief-persona';
import { briefSentences } from '@/features/morning-feed/brief-sentences';
import { goalCells } from '@/features/morning-feed/watch-list';

/*
 * The edition app (work order WO-2026-12-18-edition-app), pure and unit tested: what the screens
 * draw, taken from the brief pages as stored. Nothing here is estimated except the reading time,
 * which is the text's length at a fixed pace.
 */

/** Characters (spaces left out) read per minute. */
export const READ_CHARS_PER_MIN = 500;
const SEC_PER_MIN = 60;
const MIN_PER_HOUR = 60;

/** One field of the edition, in the goal cells' order. */
export interface EditionField {
  /** '01'..'08': its place among all fields, with or without a brief. */
  no: string;
  /** The goal cell's label (what the API names the field by). */
  cell: string;
  title: string;
  /** null = no brief to read. */
  date: string | null;
  headline: string | null;
}

export function editionFields(
  cells: readonly FeedApiCell[],
  home: Pick<MorningHomePages, 'current' | 'others'>
): EditionField[] {
  const known = new Map<string, { date: string; headline: string }>();
  for (const o of home.others) known.set(o.domain, { date: o.seen_date, headline: o.headline });
  if (home.current)
    known.set(home.current.domain, {
      date: home.current.seen_date,
      headline: home.current.headline,
    });
  return goalCells(cells).map((c, i) => {
    const k = known.get(c.label);
    return {
      no: String(i + 1).padStart(2, '0'),
      cell: c.label,
      title: c.short || c.label,
      date: k?.date ?? null,
      headline: k?.headline ?? null,
    };
  });
}

/**
 * The rows of the persona form: the server's cells in the app's field order and under the names
 * the other screens write. A cell the app does not know follows them under its own label; a field
 * the server did not offer has no row.
 */
export function personaRows(
  cells: ReadonlyArray<string>,
  fields: ReadonlyArray<{ cell: string; title: string }>
): Array<{ cell: string; title: string }> {
  const offered = new Set(cells);
  const known = fields.filter((f) => offered.has(f.cell) || offered.has(f.title));
  const used = new Set(known.flatMap((f) => [f.cell, f.title]));
  return [
    ...known.map((f) => ({ cell: offered.has(f.cell) ? f.cell : f.title, title: f.title })),
    ...cells.filter((c) => !used.has(c)).map((c) => ({ cell: c, title: c })),
  ];
}

/** What the reader is told when a persona could not be made or removed; '' = nothing to say. */
export function personaResultText(
  r: BriefPersonaResult,
  max: number,
  what: 'add' | 'remove'
): string {
  if (r === 'ok' || r === 'busy') return '';
  if (r === 'limit')
    return '맞춤은 ' + max + '개까지 만들 수 있습니다. 하나를 지운 뒤 다시 만들어 주세요.';
  if (r === 'invalid') return '이 이름으로는 만들 수 없습니다. 이름을 바꿔 다시 눌러 주세요.';
  if (r === 'gone') return '이미 지워진 맞춤입니다.';
  return what === 'add'
    ? '만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.'
    : '지우지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
}

/** What names a brief in the read record and the cache. */
export const briefKey = (cell: string, date: string): string => cell + '|' + date;

/** 2820 -> '47분', 24720 -> '6시간 52분', 40 -> '1분'. */
export function minutesLabel(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / SEC_PER_MIN));
  if (m < MIN_PER_HOUR) return m + '분';
  const rest = m % MIN_PER_HOUR;
  return Math.floor(m / MIN_PER_HOUR) + '시간' + (rest ? ' ' + rest + '분' : '');
}

/** 95 -> '1:35', 3725 -> '1:02:05'. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / SEC_PER_MIN);
  const two = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? h + ':' + two(m) + ':' + two(s % SEC_PER_MIN) : m + ':' + two(s % SEC_PER_MIN);
}

/** The videos' lengths together; null when any video has no stored length. */
export function videoSeconds(page: Pick<MorningPage, 'videos'>): number | null {
  if (page.videos.length === 0) return null;
  let sum = 0;
  for (const v of page.videos) {
    if (!v.duration_sec || v.duration_sec <= 0) return null;
    sum += v.duration_sec;
  }
  return sum;
}

/** Minutes to read the brief's text at READ_CHARS_PER_MIN, at least 1. */
export function readMinutes(page: Pick<MorningPage, 'headline' | 'core' | 'note'>): number {
  let chars = page.headline.replace(/\s/g, '').length;
  for (const c of page.core) chars += c.text.replace(/\s/g, '').length;
  for (const n of page.note)
    for (const p of n.paragraphs) chars += p.text.replace(/\s/g, '').length;
  return Math.max(1, Math.ceil(chars / READ_CHARS_PER_MIN));
}

/** One video of a brief as the evidence rows draw it. */
export interface EvidenceRow {
  /** 1-based, the brief's own video order: the number the citations carry. */
  n: number;
  videoId: string;
  channel: string;
  title: string;
  /** null = no stored length (no bar is drawn). */
  durationSec: number | null;
  /** Length against the longest video of the brief (0..1); 0 without a length. */
  share: number;
  /** Seconds the text cites, ascending, each once; a citation without a second is left out. */
  ticks: number[];
  /** Sentences that cite the video. */
  sentences: number;
}

export function evidenceRows(page: Pick<MorningPage, 'videos' | 'core' | 'note'>): EvidenceRow[] {
  const ticks = new Map<string, Set<number>>();
  const count = new Map<string, number>();
  for (const s of briefSentences(page)) {
    const seen = new Set<string>();
    for (const src of s.sources) {
      if (!ticks.has(src.video_id)) ticks.set(src.video_id, new Set());
      if (src.t > 0) ticks.get(src.video_id)!.add(Math.floor(src.t));
      if (!seen.has(src.video_id)) {
        seen.add(src.video_id);
        count.set(src.video_id, (count.get(src.video_id) ?? 0) + 1);
      }
    }
  }
  const longest = Math.max(0, ...page.videos.map((v) => v.duration_sec ?? 0));
  return page.videos.map((v, i) => {
    const d = v.duration_sec && v.duration_sec > 0 ? v.duration_sec : null;
    return {
      n: i + 1,
      videoId: v.video_id,
      channel: v.channel,
      title: v.title,
      durationSec: d,
      share: d && longest > 0 ? d / longest : 0,
      ticks: [...(ticks.get(v.video_id) ?? [])].sort((a, b) => a - b),
      sentences: count.get(v.video_id) ?? 0,
    };
  });
}

/** Where a cited second sits on its video's bar (0..1). */
export function tickAt(t: number, durationSec: number): number {
  if (durationSec <= 0) return 0;
  return Math.min(1, Math.max(0, t / durationSec));
}

/** How many sentences the brief has and how many of them carry a source. */
export function sourcedCount(page: Pick<MorningPage, 'core' | 'note'>): {
  sentences: number;
  sourced: number;
} {
  const all = briefSentences(page);
  return { sentences: all.length, sourced: all.filter((s) => s.sources.length > 0).length };
}

/** Cited places in the videos: each (video, second) once; a source without a second counts once per video. */
export function citedPlaces(rows: readonly EvidenceRow[]): number {
  return rows.reduce((a, r) => a + (r.ticks.length || (r.sentences > 0 ? 1 : 0)), 0);
}

/** What a brief was made from and how long it reads; the videos' length only when every video has one. */
export function factsOf(page: MorningPage): { videos: string; read: string } {
  const total = videoSeconds(page);
  return {
    videos:
      '영상 ' + page.videos.length + '편' + (total !== null ? ' · ' + minutesLabel(total) : ''),
    read: readMinutes(page) + '분',
  };
}

/** '문장 30개 모두 영상 출처가 있습니다' / '문장 30개 가운데 28개에 영상 출처가 있습니다'. */
export function sourcedLine(page: MorningPage): string {
  const c = sourcedCount(page);
  if (c.sentences === 0) return '';
  return c.sourced === c.sentences
    ? '문장 ' + c.sentences + '개 모두 영상 출처가 있습니다'
    : '문장 ' + c.sentences + '개 가운데 ' + c.sourced + '개에 영상 출처가 있습니다';
}

/** '2026-12-17' -> '12.17 목'. '' if not a date. */
export function shortDate(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number(m[2]) + '.' + m[3] + ' ' + '일월화수목금토'[d.getUTCDay()];
}

/* ---- the reader's own record, kept on the device ---- */

export interface ReadRecord {
  /** Briefs opened to their end or left after reading (briefKey), oldest first. */
  keys: string[];
  /** Per visit day ('YYYY-MM-DD'): fields read that day and how many there were to read. */
  days: Record<string, { cells: string[]; of: number }>;
}

export const READ_KEYS_MAX = 600;
export const READ_DAYS_MAX = 60;

export function emptyRecord(): ReadRecord {
  return { keys: [], days: {} };
}

/** A stored record made safe to use; anything unreadable gives an empty one. */
export function parseRecord(raw: unknown): ReadRecord {
  const out = emptyRecord();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { keys?: unknown; days?: unknown };
  if (Array.isArray(r.keys)) out.keys = r.keys.filter((k): k is string => typeof k === 'string');
  if (r.days && typeof r.days === 'object') {
    for (const [day, v] of Object.entries(r.days as Record<string, unknown>)) {
      const d = v as { cells?: unknown; of?: unknown };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !d || !Array.isArray(d.cells)) continue;
      out.days[day] = {
        cells: d.cells.filter((c): c is string => typeof c === 'string'),
        of: typeof d.of === 'number' && d.of > 0 ? Math.floor(d.of) : 0,
      };
    }
  }
  return out;
}

/** The record with one more brief read on `today`; the same record when nothing changes. */
export function withRead(
  rec: ReadRecord,
  today: string,
  cell: string,
  date: string,
  of: number
): ReadRecord {
  const key = briefKey(cell, date);
  const day = rec.days[today] ?? { cells: [], of };
  const hasKey = rec.keys.includes(key);
  const hasCell = day.cells.includes(cell);
  if (hasKey && hasCell && day.of === of) return rec;
  const keys = hasKey ? rec.keys : [...rec.keys, key].slice(-READ_KEYS_MAX);
  const days = {
    ...rec.days,
    [today]: { cells: hasCell ? day.cells : [...day.cells, cell], of },
  };
  const kept = Object.keys(days).sort().slice(-READ_DAYS_MAX);
  return { keys, days: Object.fromEntries(kept.map((d) => [d, days[d]!])) };
}

const MS_PER_DAY_EDITION = 86_400_000;

/** `day` moved by `by` days, as 'YYYY-MM-DD'. */
export function shiftDay(day: string, by: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + by * MS_PER_DAY_EDITION;
  return new Date(t).toISOString().slice(0, 10);
}

export interface WeekDay {
  day: string;
  /** '목' */
  label: string;
  /** 0..1: fields read that day against the fields there were. */
  share: number;
  today: boolean;
}

/** The seven days ending today, oldest first. */
export function weekOf(rec: ReadRecord, today: string): WeekDay[] {
  const out: WeekDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const day = shiftDay(today, -i);
    const d = rec.days[day];
    const date = new Date(day + 'T00:00:00Z');
    out.push({
      day,
      label: '일월화수목금토'[date.getUTCDay()] ?? '',
      share: d && d.of > 0 ? Math.min(1, d.cells.length / d.of) : 0,
      today: i === 0,
    });
  }
  return out;
}

/** Days of the week (weekOf) on which every field was read. */
export function fullDays(week: readonly WeekDay[]): number {
  return week.filter((d) => d.share >= 1).length;
}
