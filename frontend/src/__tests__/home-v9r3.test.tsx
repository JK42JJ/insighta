import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MorningPage } from '@/features/morning-cards/api';
import { briefSentences, firstCitation } from '@/features/morning-feed/brief-sentences';
import real from '@/features/morning-feed/brief-sentences.fixture.json';
import { HomeSourceFigure } from '@/features/morning-feed/HomeSourceFigure';
import { chipHalf, homeDims, homeHeadlinePx } from '@/features/morning-feed/home-layout-model';
import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { kakaoFeed } from '@/features/morning-feed/kakao-share';
import { WatchHome } from '@/features/morning-feed/WatchHome';

/** The shown domain: the chosen chip (design v12 has no domain name of its own, 2026-12-05). */
const domainOf = (q: { getAllByTestId: (id: string) => HTMLElement[] }): string | null =>
  q.getAllByTestId('mf-home-chip').find((c) => c.hasAttribute('data-on'))?.textContent ?? null;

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
    // version 7: 22 px under the head, the large picture as wide as the column (346 x 194.6)
    expect(d.gapT).toBe(22);
    expect(d.heroH).toBeCloseTo((346 * 9) / 16, 5);
  });
  it('a phone browser 390 x 663 shrinks everything together (still two chip rows, as dim() gives)', () => {
    const d = homeDims(390, 663, { top: 4, bottom: 12 });
    expect(d.fsS).toBeLessThan(1);
    expect(d.fsS).toBeGreaterThan(0.87);
    expect(d.ctaH).toBeLessThan(64);
    expect(d.chipRows).toBe(2);
    expect(d.figH).toBeGreaterThanOrEqual(130);
    // the large picture reaches over the domains (they fade), never wider than the column
    expect(d.heroH).toBeGreaterThan(d.figH);
    expect((d.heroH * 16) / 9).toBeLessThanOrEqual(346 + 1e-9);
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

describe('HomeSourceFigure large picture (design v9, 2026-12-04 version)', () => {
  const swipe = (el: Element, dx: number) => {
    fireEvent.pointerDown(el, { clientX: 200 });
    fireEvent.pointerUp(el, { clientX: 200 + dx });
  };
  const layer = () => screen.getByTestId('mf-home-fig');
  it('no thumbnail row; a swipe to the left opens the first video large with "1 / N"', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    expect(screen.queryByTestId('mf-home-fig-thumb')).toBeNull();
    const hero = screen.getByTestId('mf-home-hero');
    expect(hero.hasAttribute('data-open')).toBe(false);
    swipe(layer(), -60);
    expect(hero.hasAttribute('data-open')).toBe(true);
    expect(screen.getByTestId('mf-home-count').textContent).toBe('1 / 2');
    expect(screen.getByTestId('mf-home-hero-cap').textContent).toBe('채널 가 · 1:35');
  });
  it('open: left = next video, past the last stays; right = back, before the first it closes', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    swipe(layer(), -60);
    swipe(layer(), -60);
    expect(screen.getByTestId('mf-home-count').textContent).toBe('2 / 2');
    swipe(layer(), -60);
    expect(screen.getByTestId('mf-home-count').textContent).toBe('2 / 2');
    expect(screen.getByTestId('mf-home-hero').hasAttribute('data-open')).toBe(true);
    swipe(layer(), 60);
    expect(screen.getByTestId('mf-home-count').textContent).toBe('1 / 2');
    swipe(layer(), 60);
    expect(screen.getByTestId('mf-home-hero').hasAttribute('data-open')).toBe(false);
  });
  it('closed: a swipe to the right does nothing; no arrows (design version 7)', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    swipe(layer(), 60);
    expect(screen.getByTestId('mf-home-hero').hasAttribute('data-open')).toBe(false);
    swipe(layer(), -60);
    expect(screen.queryByTestId('mf-home-hero-prev')).toBeNull();
    expect(screen.queryByTestId('mf-home-hero-next')).toBeNull();
  });
  it('the large picture opens the brief; close puts it away; the parent hears open / closed', () => {
    const onPick = vi.fn();
    const onOpen = vi.fn();
    render(
      <HomeSourceFigure
        briefKey="k"
        seen={670}
        evidence={EVIDENCE}
        onPick={onPick}
        onOpen={onOpen}
        height={148}
        heroH={194}
        heroUp={0}
      />
    );
    swipe(layer(), -60);
    expect(onOpen).toHaveBeenLastCalledWith(true);
    const hero = screen.getByTestId('mf-home-hero');
    expect(hero.style.height).toBe('194px');
    // the count row goes under the large picture: 194 + 25 - 148
    expect(screen.getByTestId('mf-home-count').style.transform).toBe('translateY(71.0px)');
    // a click right after a swipe is the swipe's own end and is dropped; later ones count
    fireEvent.click(hero);
    expect(onPick).not.toHaveBeenCalled();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 1000);
    fireEvent.click(hero);
    expect(onPick).toHaveBeenCalledWith(EVIDENCE[0]);
    fireEvent.click(screen.getByTestId('mf-home-hero-close'));
    expect(hero.hasAttribute('data-open')).toBe(false);
    expect(onOpen).toHaveBeenLastCalledWith(false);
    vi.useRealTimers();
  });
  it('the number is a picture, not a button', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    expect(screen.getByTestId('mf-home-fig-canvas').getAttribute('role')).toBe('img');
  });
  it('without the count: nothing of the picture', () => {
    render(<HomeSourceFigure briefKey="k" evidence={EVIDENCE} />);
    expect(screen.queryByTestId('mf-home-hero')).toBeNull();
    expect(screen.queryByTestId('mf-home-count')).toBeNull();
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

describe('home page swipe and thumbnails (design v12, 2026-12-05)', () => {
  const FRAME = { vh: 844, safeTop: 47, safeBottom: 34, playerH: 219, width: 390 };
  const EV2: HomeEvidence[] = [
    { videoId: 'v1', title: 'T1', channel: 'C1', t: 75 },
    { videoId: 'v2', title: 'T2', channel: 'C2' },
  ];
  const draw = (
    o: { onOpenPage?: () => void; onEvidence?: () => void; onFocus?: () => void } = {}
  ) =>
    render(
      <WatchHome
        frame={FRAME}
        settled
        chips={[
          { cell: '기술/개발', title: '기술·개발' },
          { cell: '재테크/투자', title: '재테크' },
        ]}
        pages={{
          '기술/개발': { headline: '첫 헤드라인', seenDate: '2026-12-04' },
          '재테크/투자': { headline: '둘째 헤드라인', seenDate: '2026-12-04' },
        }}
        evidence={{ '기술/개발': EV2, '재테크/투자': [] }}
        initial="기술/개발"
        onOpen={vi.fn()}
        onOpenPage={o.onOpenPage ?? vi.fn()}
        onEvidence={o.onEvidence}
        onFocus={o.onFocus}
      />
    );
  const swipe = (el: HTMLElement, dx: number, dy: number): void => {
    fireEvent.pointerDown(el, { clientX: 200, clientY: 400, pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerMove(el, { clientX: 200 + dx / 2, clientY: 400 + dy / 2, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 200 + dx, clientY: 400 + dy, pointerId: 1 });
    fireEvent.pointerUp(el, { clientX: 200 + dx, clientY: 400 + dy, pointerId: 1 });
  };
  it('the chips are over the headline, no domain row, no number picture', () => {
    draw();
    const chips = screen.getByTestId('mf-home-chips');
    const page = screen.getByTestId('mf-home-page');
    expect(chips.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId('mf-home-persona')).toBeNull();
    expect(screen.queryByTestId('mf-home-fig')).toBeNull();
    expect(domainOf(screen)).toBe('기술·개발');
  });
  it('a swipe up on the page is the next domain, and the click that ends it is not a tap', () => {
    const onOpenPage = vi.fn();
    draw({ onOpenPage });
    const enter = screen.getByTestId('mf-home-enter');
    swipe(enter, 0, -120);
    fireEvent.click(enter);
    expect(onOpenPage).not.toHaveBeenCalled();
    expect(domainOf(screen)).toBe('재테크');
  });
  it('the page is back in place in the same frame the new domain is drawn (regression 2026-12-06)', () => {
    draw();
    const track = screen.getByTestId('mf-home-page').firstElementChild as HTMLElement;
    swipe(screen.getByTestId('mf-home-enter'), 0, -120);
    expect(domainOf(screen)).toBe('재테크');
    // no frame waited for: a frame between them showed the page after the new one
    expect(track.style.transform).toBe('');
  });
  it('the thumbnails stay mounted on one rail: a swipe moves it, no picture is drawn again', () => {
    draw();
    const imgs = Array.from(screen.getByTestId('mf-home-thumbs').querySelectorAll('img'));
    expect(imgs).toHaveLength(EV2.length);
    swipe(screen.getByTestId('mf-home-thumb'), -120, 0);
    expect(screen.getByTestId('mf-home-thumbs-n').textContent).toBe('2 / 2');
    expect(screen.getByTestId('mf-home-thumb-cap').textContent).toBe('T2');
    expect(screen.getByTestId('mf-home-thumbs-ch').textContent).toBe('C2');
    const after = Array.from(screen.getByTestId('mf-home-thumbs').querySelectorAll('img'));
    expect(after).toEqual(imgs);
  });
  it('the screen-wide thumbnail is the 1280 x 720 still, a missing one steps down (regression 2026-12-07)', () => {
    draw();
    const img = screen.getByTestId('mf-home-thumb').querySelector('img') as HTMLImageElement;
    expect(img.src).toMatch(/\/maxresdefault\.jpg$/);
    fireEvent.error(img);
    expect(img.src).toMatch(/\/sddefault\.jpg$/);
  });
  it('a swipe down before the first domain stays', () => {
    draw();
    swipe(screen.getByTestId('mf-home-enter'), 0, 120);
    expect(domainOf(screen)).toBe('기술·개발');
  });
  it('a sideways swipe on the buttons does not change the domain', () => {
    draw();
    swipe(screen.getByTestId('mf-home-enter'), -120, 0);
    expect(domainOf(screen)).toBe('기술·개발');
  });
  it('the thumbnail: caption, count, a tap opens that video; a chip moves the focus', () => {
    const onEvidence = vi.fn();
    const onFocus = vi.fn();
    draw({ onEvidence, onFocus });
    expect(screen.getByTestId('mf-home-thumb-cap').textContent).toBe('T1');
    expect(screen.getByTestId('mf-home-thumbs-ch').textContent).toBe('C1 · 1:15');
    expect(screen.getByTestId('mf-home-thumbs-n').textContent).toBe('1 / 2');
    fireEvent.click(screen.getByTestId('mf-home-thumb'));
    expect(onEvidence).toHaveBeenCalledWith('기술/개발', EV2[0]);
    expect(onFocus).toHaveBeenLastCalledWith('기술/개발', EV2[0]);
    fireEvent.click(screen.getAllByTestId('mf-home-chip')[1]!);
    expect(onFocus).toHaveBeenLastCalledWith('재테크/투자', undefined);
  });
});

describe('the number ground helpers (design v9 version 7 makeBase)', () => {
  it('tile width 9 px on a 390 px screen, kept between 7 and 12', async () => {
    const m = await import('@/features/morning-feed/home-figure-model');
    expect(m.groundTileW(390)).toBe(9);
    expect(m.groundTileW(200)).toBe(7);
    expect(m.groundTileW(800)).toBe(12);
  });
  it('an evidence cell lands on the ground grid, a pixel smaller than a tile', async () => {
    const m = await import('@/features/morning-feed/home-figure-model');
    // cell at (40, 60), cell width 6: centre x 43 -> column 4 (36); grid rows from top - one row
    const b = m.onGroundGrid([40, 60, 5, 3], 6, 50, 9);
    expect(b[0]).toBe(36.5);
    expect(b[2]).toBe(8);
    expect(b[3]).toBeCloseTo(4.0625, 6);
    const rows = (b[1] - 0.5 - (50 - 5.0625)) / 5.0625;
    expect(Math.abs(rows - Math.round(rows))).toBeLessThan(1e-9);
  });
  it('the random sequence repeats for the same number', async () => {
    const m = await import('@/features/morning-feed/home-figure-model');
    const a = m.seededRandom(m.groundSeed('612'));
    const b = m.seededRandom(m.groundSeed('612'));
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
    expect(m.groundSeed('612')).not.toBe(m.groundSeed('1,695'));
  });
});
