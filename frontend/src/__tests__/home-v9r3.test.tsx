import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MorningPage } from '@/features/morning-cards/api';
import { briefSentences, firstCitation } from '@/features/morning-feed/brief-sentences';
import real from '@/features/morning-feed/brief-sentences.fixture.json';
import { HomeSourceFigure } from '@/features/morning-feed/HomeSourceFigure';
import {
  chipHalf,
  homeDims,
  homeHeadlinePx,
  stripLayout,
  stripOffset,
} from '@/features/morning-feed/home-layout-model';
import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { kakaoFeed } from '@/features/morning-feed/kakao-share';
import { WatchHome } from '@/features/morning-feed/WatchHome';

/*
 * Home design v9, 2026-12-03 version (WO-2026-12-03-home-v9r3-kakao): layout by screen height,
 * the thumbnail row under the number, a thumbnail opening the brief at its line, the 카톡 message.
 */

const DESIGN_PAD = { top: 51, bottom: 46 };

describe('homeDims (design dim())', () => {
  it('the design screen: two chip rows, full sizes, the picture at most 182 px', () => {
    const d = homeDims(390, 844, DESIGN_PAD);
    expect(d.fsS).toBe(1);
    expect(d.chipRows).toBe(2);
    expect(d.ctaH).toBe(64);
    expect(d.chipH).toBe(44);
    expect(d.figH).toBeLessThanOrEqual(182);
    expect(d.figH).toBeGreaterThanOrEqual(130);
  });
  it('a phone browser 390 x 663 shrinks everything together (still two chip rows, as dim() gives)', () => {
    const d = homeDims(390, 663, { top: 4, bottom: 12 });
    expect(d.fsS).toBeLessThan(1);
    expect(d.fsS).toBeGreaterThan(0.87);
    expect(d.ctaH).toBeLessThan(64);
    expect(d.chipRows).toBe(2);
    expect(d.figH).toBeGreaterThanOrEqual(130);
  });
  it('the shortest design screen (640): smallest sizes, the chips fold into one row', () => {
    const d = homeDims(390, 640, DESIGN_PAD);
    expect(d.fsS).toBeCloseTo(0.8, 5);
    expect(d.chipRows).toBe(1);
    expect(d.ctaH).toBe(52);
    expect(d.chipH).toBe(40);
    expect(d.figH).toBeGreaterThanOrEqual(100);
  });
  it('headline sizes by length, scaled', () => {
    expect(homeHeadlinePx('가'.repeat(24), 1)).toBe(37);
    expect(homeHeadlinePx('가'.repeat(30), 1)).toBe(34);
    expect(homeHeadlinePx('가'.repeat(40), 1)).toBe(27);
    expect(homeHeadlinePx('가 나 다', 0.9)).toBe(33.3);
  });
  it('one chip row starts on the chosen domain half', () => {
    expect(chipHalf(0)).toBe(0);
    expect(chipHalf(3)).toBe(0);
    expect(chipHalf(4)).toBe(1);
    expect(chipHalf(7)).toBe(1);
  });
});

describe('thumbnail row', () => {
  it('up to five in one row, at most 64 px wide on the design screen', () => {
    const s = stripLayout(4, 390);
    expect(s.paged).toBe(false);
    expect(s.w).toBe(64);
    expect(stripOffset(s, 4, 3)).toBe(0);
  });
  it('from six, four at a time; the last page ends with the last one', () => {
    const s = stripLayout(9, 390);
    expect(s.paged).toBe(true);
    expect(s.pages).toBe(3);
    expect(s.w).toBeCloseTo((390 - 44 - 72 - 18) / 4, 5);
    expect(stripOffset(s, 9, 0)).toBe(-0);
    expect(stripOffset(s, 9, 1)).toBeCloseTo(-4 * s.step, 5);
    expect(stripOffset(s, 9, 2)).toBeCloseTo(-5 * s.step, 5);
  });
});

describe('firstCitation (thumbnail -> that line, James 2026-12-03)', () => {
  const page = real as unknown as MorningPage;
  it('the first sentence in reading order that cites the video, and which source it is', () => {
    const all = briefSentences(page);
    const cited = all.find((s) => s.sources.length > 1)!;
    const second = cited.sources[1]!.video_id;
    const c = firstCitation(page, second)!;
    const expected = all.find((s) => s.sources.some((x) => x.video_id === second))!;
    expect(c.sentence.id).toBe(expected.id);
    expect(c.sentence.sources[c.at]!.video_id).toBe(second);
  });
  it('none for a video the brief does not cite', () => {
    expect(firstCitation(page, 'not-in-it')).toBeNull();
  });
  it('a line of the note says so', () => {
    const p = {
      core: [{ text: '핵심 문장이다.', sources: [{ video_id: 'a', t: 3 }] }],
      note: [
        {
          heading: '노트',
          paragraphs: [{ text: '노트 문장이다.', sources: [{ video_id: 'b', t: 9 }] }],
        },
      ],
    } as unknown as MorningPage;
    expect(firstCitation(p, 'a')?.from).toBe('body');
    expect(firstCitation(p, 'b')?.from).toBe('note');
  });
});

describe('kakaoFeed (PRD F2)', () => {
  it('headline, "인사이타 아침 브리프 · 분야 · 날짜", one button to the brief', () => {
    const f = kakaoFeed(
      {
        headline: '헤드라인',
        domain: '재테크',
        date: '2026-12-03',
        url: 'https://stg.insighta.one/morning-cards?cell=x',
      },
      'https://stg.insighta.one'
    ) as {
      objectType: string;
      content: { title: string; description: string; imageUrl: string; link: unknown };
      buttons: Array<{ title: string; link: { webUrl: string; mobileWebUrl: string } }>;
    };
    expect(f.objectType).toBe('feed');
    expect(f.content.title).toBe('헤드라인');
    expect(f.content.description).toBe('인사이타 아침 브리프 · 재테크 · 12월 3일');
    // no YouTube thumbnail in the message (PRD: RMF)
    expect(f.content.imageUrl).not.toMatch(/ytimg|youtube/);
    expect(f.content.imageUrl.startsWith('https://stg.insighta.one/')).toBe(true);
    expect(f.buttons).toHaveLength(1);
    expect(f.buttons[0]!.title).toBe('브리프 보기');
    expect(f.buttons[0]!.link.mobileWebUrl).toBe('https://stg.insighta.one/morning-cards?cell=x');
  });
});

const EVIDENCE: HomeEvidence[] = [
  { videoId: 'vidA', title: '첫 영상', channel: '채널 가', t: 95 },
  { videoId: 'vidB', title: '둘째 영상', channel: '채널 나' },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('HomeSourceFigure thumbnail row', () => {
  it('a thumbnail per video, without words; a tap shows it large, and the large one opens it', () => {
    const onPick = vi.fn();
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} onPick={onPick} />);
    const thumbs = screen.getAllByTestId('mf-home-fig-thumb');
    expect(thumbs).toHaveLength(2);
    for (const t of thumbs) {
      expect(t.textContent).toBe('');
      expect(t.hasAttribute('href')).toBe(false);
      expect(t.hasAttribute('data-press')).toBe(false);
    }
    const hero = screen.getByTestId('mf-home-hero');
    expect(hero.hasAttribute('data-open')).toBe(false);
    // the thumbnail: large in the number's place (design v9 2026-12-03), not the brief yet
    fireEvent.click(thumbs[1]!);
    expect(onPick).not.toHaveBeenCalled();
    expect(hero.hasAttribute('data-open')).toBe(true);
    expect(thumbs[1]!.hasAttribute('data-picked')).toBe(true);
    expect(screen.getByTestId('mf-home-hero-cap').textContent).toBe('채널 나');
    // the large picture: the brief at that video's line (James 2026-12-03)
    fireEvent.click(hero);
    expect(onPick).toHaveBeenCalledWith(EVIDENCE[1]);
    // another thumbnail changes the large one; the chosen one again closes it
    fireEvent.click(thumbs[0]!);
    expect(screen.getByTestId('mf-home-hero-cap').textContent).toBe('채널 가 · 1:35');
    fireEvent.click(thumbs[0]!);
    expect(hero.hasAttribute('data-open')).toBe(false);
  });
  it('the close button puts the large picture away without opening the brief', () => {
    const onPick = vi.fn();
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} onPick={onPick} />);
    fireEvent.click(screen.getAllByTestId('mf-home-fig-thumb')[0]!);
    fireEvent.click(screen.getByTestId('mf-home-hero-close'));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByTestId('mf-home-hero').hasAttribute('data-open')).toBe(false);
  });
  it('the number is a picture, not a button', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    expect(screen.getByTestId('mf-home-fig-canvas').getAttribute('role')).toBe('img');
  });
  it('arrows only from six videos', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    expect(screen.queryByTestId('mf-home-strip-next')).toBeNull();
    cleanup();
    const many = Array.from({ length: 7 }, (_x, k) => ({
      videoId: 'v' + k,
      title: 't',
      channel: 'c',
    }));
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={many} />);
    expect(screen.getByTestId('mf-home-strip-next')).toBeTruthy();
    expect((screen.getByTestId('mf-home-strip-prev') as HTMLButtonElement).disabled).toBe(true);
  });
  it('without the count, no row either (2026-12-02)', () => {
    render(<HomeSourceFigure briefKey="k" evidence={EVIDENCE} />);
    expect(screen.queryByTestId('mf-home-strip')).toBeNull();
  });
});

describe('home bookmark (design v9, James 2026-12-04)', () => {
  const FRAME = { vh: 844, safeTop: 47, safeBottom: 34, playerH: 219, width: 390 };
  const draw = (saved: boolean, onSave = vi.fn()) =>
    render(
      <WatchHome
        frame={FRAME}
        chips={[
          { cell: '기술/개발', title: '기술·개발' },
          { cell: '재테크/투자', title: '재테크' },
        ]}
        pages={{
          '기술/개발': { headline: '첫 헤드라인', seenDate: '2026-12-04' },
          '재테크/투자': { headline: '둘째 헤드라인', seenDate: '2026-12-04' },
        }}
        initial="기술/개발"
        onOpen={vi.fn()}
        onOpenPage={vi.fn()}
        isSaved={(cell) => saved && cell === '기술/개발'}
        onSave={onSave}
      />
    );
  it('shows the shown headline saved or not, and asks for the other state', () => {
    const onSave = vi.fn();
    draw(false, onSave);
    const b = screen.getByTestId('mf-home-save');
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.getAttribute('aria-label')).toBe('헤드라인 저장');
    fireEvent.click(b);
    expect(onSave).toHaveBeenCalledWith('기술/개발', true);
  });
  it('a saved headline: filled, and a tap unsaves it', () => {
    const onSave = vi.fn();
    draw(true, onSave);
    const b = screen.getByTestId('mf-home-save');
    expect(b.hasAttribute('data-on')).toBe(true);
    expect(b.getAttribute('aria-label')).toBe('저장 취소');
    fireEvent.click(b);
    expect(onSave).toHaveBeenCalledWith('기술/개발', false);
  });
  it('no onSave: no bookmark', () => {
    render(
      <WatchHome
        frame={FRAME}
        chips={[{ cell: '기술/개발', title: '기술·개발' }]}
        pages={{ '기술/개발': { headline: 'H', seenDate: '2026-12-04' } }}
        initial="기술/개발"
        onOpen={vi.fn()}
        onOpenPage={vi.fn()}
      />
    );
    expect(screen.queryByTestId('mf-home-save')).toBeNull();
  });
});
