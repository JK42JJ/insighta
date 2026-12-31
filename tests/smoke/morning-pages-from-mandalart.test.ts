import {
  convertMandalart,
  pageFileName,
  parseCli,
  parseMandalartBrief,
  splitSentences,
  stripInlineMarkdown,
  USAGE,
  youtubeIdFromUrl,
} from '../../scripts/morning-pages/from-mandalart';
import { validatePage, type Page } from '@/modules/morning-feed/pages';
import { FeedValidationError } from '@/modules/morning-feed/feed';

export {};

/*
 * scripts/morning-pages/from-mandalart.ts turns one Agentic Coding mandalart brief markdown into
 * the 8 morning page JSON files (goal cell order) that import-page.ts loads. The fixture below
 * is synthetic and small: 8 sections, 10 videos each, no real brief text.
 */

const GOAL_CELLS = [
  '기술/개발',
  '비즈니스/커리어',
  '재테크/투자',
  '학습/교육',
  '건강/피트니스',
  '인간관계/커뮤니티',
  '창작/예술',
  '라이프스타일/여행',
];

/** 11 characters of [A-Za-z0-9_-], unique per (section, video). */
function vid(section: number, k: number): string {
  return `vid${section}${String(k).padStart(2, '0')}xxxxx`;
}

/** Article sentences of section `s`; `counts` overrides the per-section sentence count. */
function sentencesFor(s: number, counts: Record<number, number>): number {
  return counts[s] ?? 3;
}

interface BriefOptions {
  /** Per-section article sentence counts (default 3 everywhere). */
  counts?: Record<number, number>;
  /** Sections to leave out (default none). */
  drop?: number[];
  date?: string;
  /** Section whose headline line is removed. */
  noHeadline?: number;
  /** Section whose first video URL carries no video id. */
  badUrl?: number;
}

function syntheticBrief(opts: BriefOptions = {}): string {
  const lines: string[] = [
    `# 🧭 Agentic Coding 만다라트 브리핑 — ${opts.date ?? '2026-12-31'}`,
    '',
  ];
  lines.push('## 🗺️ 만다라트 8개 분야 헤드라인 요약', '', '1. **분야 1** — 요약', '');
  for (let s = 1; s <= 8; s++) {
    if (opts.drop?.includes(s)) continue;
    lines.push(`## ${s}. 분야 ${s} 주제`);
    if (opts.noHeadline !== s) lines.push(`**헤드라인**: 분야 ${s} **헤드라인**`);
    lines.push('', '### 인사이트 기사', '');
    const n = sentencesFor(s, opts.counts ?? {});
    lines.push(
      Array.from({ length: n }, (_, i) => `분야 ${s} 인사이트 문장 ${i + 1}이다.`).join(' ')
    );
    lines.push('', `### 추천 영상 (10편)`, '');
    for (let k = 1; k <= 10; k++) {
      lines.push(`${k}. **Tool${k} 영상 ${s}-${k}** — *채널 ${k}*`);
      lines.push(`   - Tool${k} 도구를 다루는 요약 ${s}-${k}.`);
      const url =
        opts.badUrl === s && k === 1
          ? 'https://www.youtube.com/watch?v=too-short'
          : `https://www.youtube.com/watch?v=${vid(s, k)}`;
      lines.push(`   - ${url}`);
    }
    lines.push('', '---', '');
  }
  return lines.join('\n');
}

describe('from-mandalart: brief -> 8 pages', () => {
  it('writes 8 validated pages, one per goal cell, in goal cell order', () => {
    const pages = convertMandalart(syntheticBrief());
    expect(pages).toHaveLength(8);
    expect(pages.map((p) => p.domain)).toEqual(GOAL_CELLS);
    for (const page of pages) {
      expect(page.seen_date).toBe('2026-12-31');
      expect(() => validatePage(page)).not.toThrow();
    }
  });

  it('honours the section number: section 1 is 기술/개발, section 8 is 라이프스타일/여행', () => {
    const brief = parseMandalartBrief(syntheticBrief());
    expect(brief.date).toBe('2026-12-31');
    expect(brief.sections.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const pages = convertMandalart(syntheticBrief());
    expect(pages[0]?.headline).toBe('분야 1 헤드라인');
    expect(pages[7]?.headline).toBe('분야 8 헤드라인');
    expect(pages[0]?.videos[0]?.video_id).toBe(vid(1, 1));
    expect(pages[7]?.videos[9]?.video_id).toBe(vid(8, 10));
  });

  it('builds core: 3 article sentences in para 1, 2 video sentences in para 2 (5 in all)', () => {
    const [page] = convertMandalart(syntheticBrief());
    expect(page).toBeDefined();
    const core = (page as Page).core;
    expect(core).toHaveLength(5);
    expect(core.filter((c) => c.para === 1)).toHaveLength(3);
    expect(core.filter((c) => c.para === 2)).toHaveLength(2);
    expect(core.slice(0, 3).map((c) => c.text)).toEqual([
      '분야 1 인사이트 문장 1이다.',
      '분야 1 인사이트 문장 2이다.',
      '분야 1 인사이트 문장 3이다.',
    ]);
    const ids = new Set((page as Page).videos.map((v) => v.video_id));
    for (const item of core) {
      expect(item.sources.length).toBeGreaterThanOrEqual(1);
      for (const src of item.sources) {
        expect(src.t).toBe(0);
        expect(ids.has(src.video_id)).toBe(true);
      }
    }
  });

  it('keeps 10 videos with video_id/title/channel/useful_for and invents no published_at, duration_sec or role', () => {
    const [page] = convertMandalart(syntheticBrief());
    const p = page as Page;
    expect(p.videos).toHaveLength(10);
    expect(p.videos[0]).toEqual({
      video_id: vid(1, 1),
      title: 'Tool1 영상 1-1',
      channel: '채널 1',
      useful_for: 'Tool1 도구를 다루는 요약 1-1.',
    });
    for (const v of p.videos) {
      expect(Object.keys(v).sort()).toEqual(['channel', 'title', 'useful_for', 'video_id']);
    }
    expect(p.note).toEqual([]);
  });

  it('adjusts the extra paragraph to the article length: 2 -> 5, 5 -> 7, 8 -> 8 with no para 2', () => {
    const counts = { 1: 2, 2: 5, 3: 8 };
    const pages = convertMandalart(syntheticBrief({ counts }));
    expect(pages[0]?.core).toHaveLength(5);
    expect(pages[0]?.core.filter((c) => c.para === 2)).toHaveLength(3);
    expect(pages[1]?.core).toHaveLength(7);
    expect(pages[1]?.core.filter((c) => c.para === 1)).toHaveLength(5);
    expect(pages[1]?.core.filter((c) => c.para === 2)).toHaveLength(2);
    expect(pages[2]?.core).toHaveLength(8);
    expect(pages[2]?.core.every((c) => c.para === 1)).toBe(true);
    for (const page of pages) expect(() => validatePage(page)).not.toThrow();
  });

  it('cites the video sharing the most words, and the video in the sentence’s own position when none does', () => {
    const brief = syntheticBrief().replace(
      '분야 1 인사이트 문장 1이다.',
      '우리는 Tool7을 중심으로 본다.'
    );
    const [page] = convertMandalart(brief);
    expect(page?.core[0]?.sources[0]?.video_id).toBe(vid(1, 7));
    // no shared word: sentence i cites video i
    expect(page?.core[1]?.text).toBe('분야 1 인사이트 문장 2이다.');
    expect(page?.core[1]?.sources[0]?.video_id).toBe(vid(1, 2));
  });

  it('builds the paragraph 2 sentences from videos not cited yet, citing each at t:0', () => {
    const pages = convertMandalart(syntheticBrief());
    const p = pages[0] as Page;
    const para1Ids = new Set(p.core.filter((c) => c.para === 1).map((c) => c.sources[0]?.video_id));
    const para2 = p.core.filter((c) => c.para === 2);
    expect(para2[0]?.sources[0]?.video_id).not.toBe(
      para1Ids.has(para2[0]?.sources[0]?.video_id ?? '')
    );
    expect(new Set(para2.map((c) => c.sources[0]?.video_id)).size).toBe(2);
    expect(para2[0]?.text).toContain('에 대해 다룬다.');
    expect(para2[0]?.text).toContain('「Tool');
    expect(para2[0]?.sources[0]?.t).toBe(0);
  });

  it('strips markdown from headline, article and video lines', () => {
    const brief = syntheticBrief().replace(
      '분야 1 인사이트 문장 1이다.',
      '**강조**와 `코드`와 [링크](https://example.com)가 있다.'
    );
    const [page] = convertMandalart(brief);
    expect(page?.headline).toBe('분야 1 헤드라인');
    expect(page?.core[0]?.text).toBe('강조와 코드와 링크가 있다.');
    expect(stripInlineMarkdown('**a** `b` [c](https://x.y)')).toBe('a b c');
  });

  it('splits Korean sentences without breaking decimals or abbreviations', () => {
    expect(splitSentences('Qwen 3.8 27B를 쓴다. 다음 문장이다.')).toEqual([
      'Qwen 3.8 27B를 쓴다.',
      '다음 문장이다.',
    ]);
    expect(splitSentences('A가 B와 vs. C를 비교한다. 끝.')).toEqual([
      'A가 B와 vs. C를 비교한다.',
      '끝.',
    ]);
    expect(splitSentences('youtube.com 의 영상이다.')).toEqual(['youtube.com 의 영상이다.']);
    expect(splitSentences('하나? 둘! 셋.')).toEqual(['하나?', '둘!', '셋.']);
  });

  it('reads the video id from the watch, youtu.be and shorts URLs and refuses anything else', () => {
    expect(youtubeIdFromUrl(`https://www.youtube.com/watch?v=${vid(1, 1)}`)).toBe(vid(1, 1));
    expect(youtubeIdFromUrl('https://youtu.be/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeIdFromUrl('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeIdFromUrl('https://www.youtube.com/watch?v=too-short')).toBeNull();
  });

  it('names each output file by date, order and cell', () => {
    const [page] = convertMandalart(syntheticBrief());
    expect(pageFileName(page as Page, 0)).toBe('2026-12-31-01-기술-개발.json');
    expect(pageFileName(page as Page, 1)).toBe('2026-12-31-02-기술-개발.json');
  });
});

describe('from-mandalart: refusals', () => {
  const message = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    return '';
  };

  it('refuses a brief heading without a date', () => {
    const md = syntheticBrief().replace('— 2026-12-31', '');
    expect(message(() => convertMandalart(md))).toMatch(/no YYYY-MM-DD date/);
  });

  it('refuses a section without a headline, an article or videos', () => {
    expect(message(() => convertMandalart(syntheticBrief({ noHeadline: 3 })))).toMatch(
      /section 3: no "\*\*헤드라인\*\*:" line/
    );
    expect(
      message(() => convertMandalart(syntheticBrief().replace('### 인사이트 기사', '### 기사')))
    ).toMatch(/no "### 인사이트 기사" block/);
    expect(
      message(() => convertMandalart(syntheticBrief().replace('### 추천 영상 (10편)', '### 영상')))
    ).toMatch(/no "### 추천 영상" block/);
  });

  it('refuses fewer or more than 8 sections, or a gap in the numbering', () => {
    expect(message(() => convertMandalart(syntheticBrief({ drop: [8] })))).toMatch(
      /7 numbered sections; 8 goal cells/
    );
    const withNine = `${syntheticBrief()}\n## 9. 분야 9 주제\n**헤드라인**: 아홉\n`;
    expect(message(() => convertMandalart(withNine))).toMatch(/no "### 인사이트 기사" block/);
    const gap = syntheticBrief().replace('## 4. 분야 4 주제', '## 9. 분야 4 주제');
    expect(message(() => convertMandalart(gap))).toMatch(/no section 4/);
  });

  it('refuses a video URL without an 11-character id and an article longer than the core cap', () => {
    expect(message(() => convertMandalart(syntheticBrief({ badUrl: 2 })))).toMatch(
      /section 2 video 1: no 11-character YouTube id/
    );
    expect(message(() => convertMandalart(syntheticBrief({ counts: { 1: 9 } })))).toMatch(
      /9 sentences; a page core holds at most 8/
    );
  });

  it('lets validatePage reject a page it cannot accept', () => {
    const brief = syntheticBrief().replace('**헤드라인**: 분야 5 **헤드라인**', '**헤드라인**: ');
    expect(() => convertMandalart(brief)).toThrow(Error);
    expect(message(() => convertMandalart(brief))).toMatch(/empty headline/);
    expect(() => validatePage({ domain: '없는셀', core: [] })).toThrow(FeedValidationError);
  });

  it('parses the CLI: --file and --out are both required, unknown flags are refused', () => {
    expect(parseCli(['--file', 'brief.md', '--out', 'pages'])).toEqual({
      file: 'brief.md',
      out: 'pages',
    });
    expect(message(() => parseCli(['--file', 'brief.md']))).toBe(USAGE);
    expect(message(() => parseCli(['--file', 'brief.md', '--out']))).toMatch(
      /missing value for --out/
    );
    expect(message(() => parseCli(['--file', 'brief.md', '--out', 'pages', '--write']))).toMatch(
      /unknown argument: --write/
    );
  });
});
