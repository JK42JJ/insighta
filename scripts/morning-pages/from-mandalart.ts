/**
 * Convert one Agentic Coding mandalart brief (agentic-coding-brief-YYYY-MM-DD.md) into the 8
 * morning page JSON files (one per goal cell) that import-page.ts loads into
 * public.morning_pages. Reads one markdown file and writes JSON files into --out; no database
 * access, no network.
 *
 *   npx tsx scripts/morning-pages/from-mandalart.ts --file <brief.md> --out <dir>
 *
 * The brief layout it reads (the daily 06:00 brief):
 *   # ... — YYYY-MM-DD          seen_date
 *   ## N. <field>  (N = 1..8)   section N is goal cell N in FEED_CELLS order (the order the
 *                               staging chart's personaLabels.agentic cells also follow)
 *     **헤드라인**: ...          headline
 *     ### 인사이트 기사           article sentences -> core paragraph 1
 *     ### 추천 영상 (10편)        videos: video_id, title, channel, useful_for
 *
 * The page is built by rule, not invented. The brief carries no per-sentence video timestamps and
 * fewer article sentences than a page core needs, so:
 *   - core paragraph 1 is the article's sentences in order; each cites one of the section's
 *     videos at t:0, the one whose title/summary shares the most words with the sentence (a
 *     sentence that shares none cites the video in its own position);
 *   - core paragraph 2 is 2 sentences built from the first recommended videos not cited above
 *     (fewer at 7 article sentences, none at 8): "<channel>의 「<title>」 영상은 <useful_for>에
 *     대해 다룬다." Each cites its video at t:0. They bring the core to ARTICLE_CORE_MIN
 *     sentences and keep it to two paragraphs;
 *   - note is empty: the brief has no note sections;
 *   - videos are the section's list as given. published_at, duration_sec and role stay absent
 *     because the brief does not carry them (validatePage accepts that; nothing is made up).
 * Every page passes validatePage before it is written; the first page that fails stops the run.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { FEED_CELLS } from '../../src/modules/morning-feed/feed';
import {
  ARTICLE_CORE_MAX,
  ARTICLE_CORE_MIN,
  validatePage,
  type Page,
  type PageCoreItem,
  type PageVideo,
} from '../../src/modules/morning-feed/pages';

export const USAGE = 'usage: --file <brief.md> --out <dir>';

/** The goal cells in the order the brief's numbered sections follow. */
const GOAL_CELLS: readonly string[] = FEED_CELLS.filter((c) => c.dom !== -1).map((c) => c.label);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HEADING_DATE_RE = /[—–-]\s*(\d{4}-\d{2}-\d{2})(?!\d)/;
const SECTION_RE = /^##\s+(\d+)\.\s+(.+?)\s*$/;
const HEADLINE_RE = /^\*\*헤드라인\*\*\s*:\s*(.+?)\s*$/;
const ARTICLE_RE = /^###\s+인사이트\s+기사\s*$/;
const VIDEOS_RE = /^###\s+추천\s+영상/;
const VIDEO_ITEM_RE = /^(\d+)\.\s+\*\*(.+)\*\*\s+[—–-]\s+\*(.+?)\*\s*$/;

export interface BriefVideo {
  video_id: string;
  title: string;
  channel: string;
  useful_for: string;
}

export interface BriefSection {
  /** Section number in the brief: 1..8, goal cell order. */
  index: number;
  /** Section heading as written ("에이전트 아키텍처 · 오케스트레이션"). */
  title: string;
  headline: string;
  /** The insight article's sentences, in order, inline markdown removed. */
  article: string[];
  videos: BriefVideo[];
}

export interface MandalartBrief {
  /** YYYY-MM-DD from the brief's H1. */
  date: string;
  sections: BriefSection[];
}

/** `**bold**`, `` `code` `` and [text](url) lose their markdown; whitespace folds to one space. */
export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words that end in a period without ending the sentence ("vs.", "e.g.", "i.e.", ...). */
const ABBREVIATIONS = new Set(['vs', 'e.g', 'i.e', 'etc', 'al', 'no', 'fig', 'dr', 'mr', 'ms']);

/**
 * Split a Korean/English paragraph into its sentences: a boundary is `.`, `?` or `!` followed by
 * whitespace or the end, except after a decimal point ("3.8"), a domain ("youtube.com") or an
 * abbreviation ("vs."). A closing quote or bracket right after the mark belongs to the sentence.
 */
export function splitSentences(paragraph: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < paragraph.length; i++) {
    const ch = paragraph[i];
    if (ch !== '.' && ch !== '?' && ch !== '!') continue;
    const next = paragraph[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    if (ch === '.') {
      const word = /([A-Za-z][A-Za-z.]*)$/.exec(paragraph.slice(start, i))?.[1];
      if (word && ABBREVIATIONS.has(word.toLowerCase())) continue;
    }
    let end = i + 1;
    while (end < paragraph.length && /[)\]"'’”]/.test(paragraph[end] ?? '')) end++;
    out.push(paragraph.slice(start, end).trim());
    start = end;
    i = end - 1;
  }
  const tail = paragraph.slice(start).trim();
  if (tail) out.push(tail);
  return out.filter((s) => s.length > 0);
}

/** The 11-character YouTube id in a watch / youtu.be / shorts / live / embed URL, or null. */
export function youtubeIdFromUrl(url: string): string | null {
  const m =
    /(?:[?&]v=|\/shorts\/|\/live\/|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(
      url
    );
  return m?.[1] ?? null;
}

interface RawSection {
  index: number;
  title: string;
  lines: string[];
}

function splitSections(markdown: string): RawSection[] {
  const sections: RawSection[] = [];
  let current: RawSection | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const m = SECTION_RE.exec(line);
    if (m) {
      current = { index: Number(m[1]), title: (m[2] ?? '').trim(), lines: [] };
      sections.push(current);
      continue;
    }
    if (/^##\s+/.test(line)) {
      current = null; // another H2 (the headline summary, the news list) ends the section
      continue;
    }
    if (current) current.lines.push(line);
  }
  return sections;
}

function parseVideos(section: RawSection): BriefVideo[] {
  const lines = section.lines;
  const start = lines.findIndex((l) => VIDEOS_RE.test(l));
  if (start === -1) throw new Error(`section ${section.index}: no "### 추천 영상" block`);
  const videos: BriefVideo[] = [];
  let item: { number: number; title: string; channel: string; useful: string; url: string } | null =
    null;
  const flush = (): void => {
    if (!item) return;
    const where = `section ${section.index} video ${item.number}`;
    if (!item.title) throw new Error(`${where}: empty title`);
    if (!item.channel) throw new Error(`${where}: empty channel`);
    if (!item.useful) throw new Error(`${where}: no useful_for line`);
    if (!item.url) throw new Error(`${where}: no YouTube URL line`);
    const id = youtubeIdFromUrl(item.url);
    if (!id || !VIDEO_ID_RE.test(id)) {
      throw new Error(`${where}: no 11-character YouTube id in ${item.url}`);
    }
    videos.push({
      video_id: id,
      title: item.title,
      channel: item.channel,
      useful_for: item.useful,
    });
    item = null;
  };
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (/^---\s*$/.test(line) || /^##\s+/.test(line)) break;
    const m = VIDEO_ITEM_RE.exec(line);
    if (m) {
      flush();
      item = {
        number: Number(m[1]),
        title: stripInlineMarkdown(m[2] ?? ''),
        channel: stripInlineMarkdown(m[3] ?? ''),
        useful: '',
        url: '',
      };
      continue;
    }
    const bullet = /^\s*[-*]\s+(.+?)\s*$/.exec(line);
    if (!bullet || !item) continue;
    const content = bullet[1] ?? '';
    if (/^https?:\/\//.test(content) || /youtu\.?be/.test(content)) item.url = content;
    else if (!item.useful) item.useful = stripInlineMarkdown(content);
  }
  flush();
  if (videos.length === 0) throw new Error(`section ${section.index}: no videos found`);
  const ids = new Set<string>();
  for (const v of videos) {
    if (ids.has(v.video_id)) {
      throw new Error(`section ${section.index}: duplicate video_id ${v.video_id}`);
    }
    ids.add(v.video_id);
  }
  return videos;
}

function parseSection(section: RawSection): BriefSection {
  const headlineLine = section.lines.map((l) => HEADLINE_RE.exec(l)).find((m) => m !== null);
  if (!headlineLine) throw new Error(`section ${section.index}: no "**헤드라인**:" line`);
  const headline = stripInlineMarkdown(headlineLine[1] ?? '');
  if (!headline) throw new Error(`section ${section.index}: empty headline`);

  const start = section.lines.findIndex((l) => ARTICLE_RE.test(l));
  if (start === -1) throw new Error(`section ${section.index}: no "### 인사이트 기사" block`);
  const articleLines: string[] = [];
  for (let i = start + 1; i < section.lines.length; i++) {
    const line = section.lines[i] ?? '';
    if (/^###\s+/.test(line) || /^---\s*$/.test(line)) break;
    articleLines.push(line);
  }
  const article = articleLines
    .join('\n')
    .split(/\n\s*\n/)
    .map((p) => stripInlineMarkdown(p))
    .filter((p) => p.length > 0)
    .flatMap((p) => splitSentences(p));
  if (article.length === 0) throw new Error(`section ${section.index}: empty insight article`);

  return {
    index: section.index,
    title: section.title,
    headline,
    article,
    videos: parseVideos(section),
  };
}

/** Parse the brief markdown: the H1 date and the 8 numbered sections as written. */
export function parseMandalartBrief(markdown: string): MandalartBrief {
  const firstHeading = markdown
    .split(/\r?\n/)
    .find((l) => /^#\s+/.test(l))
    ?.trim();
  const date = firstHeading ? HEADING_DATE_RE.exec(firstHeading)?.[1] : undefined;
  if (!date) throw new Error('brief heading carries no YYYY-MM-DD date');
  const sections = splitSections(markdown).map(parseSection);
  if (sections.length === 0) throw new Error('no numbered "## N. <field>" sections found');
  return { date, sections };
}

// --- sentence -> video citation -------------------------------------------------------------

const ASCII_TOKEN_RE = /[a-z0-9][a-z0-9+#.-]*/g;
const HANGUL_TOKEN_RE = /[가-힣]{2,}/g;

function isHangulToken(t: string): boolean {
  const c = t.charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3;
}

function tokens(text: string): string[] {
  const lower = text.toLowerCase();
  const ascii = (lower.match(ASCII_TOKEN_RE) ?? [])
    .map((w) => w.replace(/\.+$/, ''))
    .filter((w) => w.length >= 2);
  const hangul = lower.match(HANGUL_TOKEN_RE) ?? [];
  return [...new Set([...ascii, ...hangul])];
}

/**
 * Shared-word score. ASCII words (names, numbers) must match exactly; Korean words are compared
 * by their first two syllables because a particle sticks to the word ("그래프의" ~ "그래프").
 */
function overlapScore(sentence: string[], video: string[]): number {
  let score = 0;
  for (const s of sentence) {
    if (isHangulToken(s)) {
      const stem = s.slice(0, 2);
      if (video.some((v) => isHangulToken(v) && v.slice(0, 2) === stem)) score += 1;
    } else if (video.includes(s)) {
      score += 2;
    }
  }
  return score;
}

/** Index of the video sharing the most words with the sentence, or -1 when none shares a word. */
function bestVideoIndex(sentence: string, videos: readonly BriefVideo[]): number {
  const st = tokens(sentence);
  let best = -1;
  let bestScore = 0;
  videos.forEach((v, i) => {
    const score = overlapScore(st, tokens(`${v.title} ${v.useful_for} ${v.channel}`));
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** The pointer sentence built from a recommended video for core paragraph 2. */
function videoSentence(v: BriefVideo, ordinal: number): string {
  const summary = v.useful_for.replace(/[.。]+$/, '').trim();
  const frame = ordinal % 2 === 0 ? `${summary}에 대해 다룬다` : `${summary}에 관한 내용을 담았다`;
  return `${v.channel}의 「${v.title}」 영상은 ${frame}.`;
}

/** How many video sentences paragraph 2 carries: 2, fewer when the article already fills the cap. */
function extraSentenceCount(articleSentences: number): number {
  return Math.min(
    Math.max(2, ARTICLE_CORE_MIN - articleSentences),
    Math.max(0, ARTICLE_CORE_MAX - articleSentences)
  );
}

/**
 * One section -> one page for `domain`. Core: article sentences (para 1) then video sentences
 * (para 2); every sentence cites a listed video at t:0.
 */
export function buildPage(domain: string, date: string, section: BriefSection): Page {
  const videos: PageVideo[] = section.videos.map((v) => ({
    video_id: v.video_id,
    title: v.title,
    channel: v.channel,
    useful_for: v.useful_for,
  }));
  if (section.article.length > ARTICLE_CORE_MAX) {
    throw new Error(
      `section ${section.index}: the insight article has ${section.article.length} sentences; a page core holds at most ${ARTICLE_CORE_MAX}`
    );
  }
  const core: PageCoreItem[] = section.article.map((text, i) => {
    const pick = bestVideoIndex(text, section.videos);
    const video = section.videos[pick >= 0 ? pick : i % section.videos.length];
    if (!video) throw new Error(`section ${section.index}: no video to cite sentence ${i + 1}`);
    return { text, sources: [{ video_id: video.video_id, t: 0 }], para: 1 as const };
  });

  const extra = extraSentenceCount(core.length);
  if (extra > 0) {
    const cited = new Set(core.flatMap((c) => c.sources.map((s) => s.video_id)));
    const pool = [
      ...section.videos.filter((v) => !cited.has(v.video_id)),
      ...section.videos.filter((v) => cited.has(v.video_id)),
    ];
    for (let k = 0; k < extra; k++) {
      const v = pool[k % pool.length];
      if (!v) throw new Error(`section ${section.index}: no video for extra sentence ${k + 1}`);
      core.push({ text: videoSentence(v, k), sources: [{ video_id: v.video_id, t: 0 }], para: 2 });
    }
  }

  return {
    domain,
    seen_date: date,
    headline: section.headline,
    core,
    note: [],
    videos,
  };
}

/**
 * Parsed brief -> 8 pages in goal cell order. Sections must be exactly 1..8: section N is
 * goal cell N (the order the brief's own headline summary and the persona cell labels follow).
 */
export function toPages(brief: MandalartBrief): Page[] {
  if (brief.sections.length !== GOAL_CELLS.length) {
    throw new Error(
      `the brief has ${brief.sections.length} numbered sections; ${GOAL_CELLS.length} goal cells need one each`
    );
  }
  const byIndex = new Map(brief.sections.map((s) => [s.index, s]));
  if (byIndex.size !== brief.sections.length)
    throw new Error('duplicate section numbers in the brief');
  return GOAL_CELLS.map((domain, i) => {
    const section = byIndex.get(i + 1);
    if (!section) throw new Error(`the brief has no section ${i + 1}`);
    return validatePage(buildPage(domain, brief.date, section));
  });
}

/** Brief markdown -> 8 validated pages. Throws on the first section or page that does not hold. */
export function convertMandalart(markdown: string): Page[] {
  return toPages(parseMandalartBrief(markdown));
}

/** File name of one page in --out: `<date>-<NN>-<cell>.json` (the cell's slash becomes a dash). */
export function pageFileName(page: Page, index: number): string {
  const slug = page.domain.replace(/\//g, '-');
  return `${page.seen_date}-${String(index + 1).padStart(2, '0')}-${slug}.json`;
}

export interface CliArgs {
  file: string;
  out: string;
}

export function parseCli(argv: string[]): CliArgs {
  let file = '';
  let out = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a !== '--file' && a !== '--out') throw new Error(`unknown argument: ${a}`);
    if (v === undefined || v === '' || v.startsWith('--'))
      throw new Error(`missing value for ${a}`);
    if (a === '--file') file = v;
    else out = v;
    i++;
  }
  if (!file || !out) throw new Error(USAGE);
  return { file, out };
}

function main(): void {
  if (process.argv.slice(2).includes('--help')) {
    console.log(USAGE);
    return;
  }
  const args = parseCli(process.argv.slice(2));
  const pages = convertMandalart(readFileSync(args.file, 'utf8'));
  mkdirSync(args.out, { recursive: true });
  pages.forEach((page, i) => {
    const name = pageFileName(page, i);
    writeFileSync(join(args.out, name), `${JSON.stringify(page, null, 2)}\n`);
    const para1 = page.core.filter((c) => c.para === 1).length;
    const para2 = page.core.filter((c) => c.para === 2).length;
    console.log(
      `${name}: core=${page.core.length} (para1=${para1} para2=${para2}) videos=${page.videos.length} validatePage=ok`
    );
    console.log(`  headline: ${page.headline}`);
  });
  console.log(`${pages.length} pages written to ${args.out}`);
}

if (require.main === module) {
  try {
    main();
  } catch (e: unknown) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
