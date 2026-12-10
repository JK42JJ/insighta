import { readFileSync } from 'node:fs';

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { MorningPage } from '@/features/morning-cards/api';
import { AppNav } from '@/features/morning-feed/AppNav';
import { citationNear } from '@/features/morning-feed/brief-sentences';
import { homeV12Dims } from '@/features/morning-feed/home-layout-model';
import { PageWithWatch } from '@/features/morning-feed/PageWithWatch';
import { SavedScreen, type SavedItem } from '@/features/morning-feed/SavedScreen';
import { neighbourWithPage } from '@/features/morning-feed/watch-home-model';
import { AccountSheet } from '@/features/morning-feed/watch-r3-screens';

vi.mock('@/features/morning-feed/watch-home-fonts', () => ({
  ensureHomeFonts: () => undefined,
  loadBriefFonts: () => undefined,
}));
vi.mock('@/features/morning-feed/WatchPlayer', () => ({ WatchPlayer: () => null }));
// the docked player's YouTube player: its target as attributes, a fixed position
vi.mock('@/features/morning-feed/SourcePlayer', () => ({
  SourcePlayer: (p: {
    target: { videoId: string; t: number; key: number };
    handle: { current: unknown };
  }) => {
    p.handle.current = { pause: () => undefined, position: () => 321 };
    return (
      <div data-testid="src-player" data-video={p.target.videoId} data-t={String(p.target.t)} />
    );
  },
}));
vi.mock('@/features/morning-feed/youtube-iframe-api', async (orig) => ({
  ...(await orig<typeof import('@/features/morning-feed/youtube-iframe-api')>()),
  loadYouTubeApi: () => new Promise(() => undefined),
}));

/*
 * Design "Insighta Home Concept v12" (2026-12-05): the app menu, the home's layout, the article's
 * top player and its way to the video screen and back, the saved headlines.
 */

const FRAME = { vh: 664, safeTop: 0, safeBottom: 0, playerH: 219, width: 390 };
const A = 'aaaaaaaaaaa';
const B = 'bbbbbbbbbbb';
const PAGE: MorningPage = {
  domain: '기술/개발',
  seen_date: '2026-11-25',
  headline: '헤드라인',
  core: [
    { text: '첫 문장이다.', sources: [{ video_id: A, t: 200 }], para: 1 },
    { text: '둘째 문장이다.', sources: [{ video_id: B, t: 0 }], para: 1 },
    { text: '셋째 문장이다.', sources: [{ video_id: A, t: 260 }], para: 1 },
  ],
  note: [],
  videos: [
    { video_id: A, title: '영상 A', channel: '채널A', useful_for: '' },
    { video_id: B, title: '영상 B', channel: '채널B', useful_for: '' },
  ],
};

describe('homeV12Dims (v12 layout rules, 2026-12-10)', () => {
  /** What the column holds, top to bottom, with a four-line headline at the 34 px tier. */
  const used = (d: ReturnType<typeof homeV12Dims>): number =>
    44 +
    d.gapT +
    44 +
    d.headGap +
    Math.ceil(4 * 34 * 1.24 * d.fsS) +
    d.ctaGap +
    d.ctaH +
    d.thumbGap +
    d.figH +
    26 +
    d.endGap;
  const SIZES: [number, number][] = [
    [360, 560],
    [360, 640],
    [375, 553],
    [375, 667],
    [390, 663],
    [390, 750],
    [412, 780],
    [430, 800],
    [430, 932],
  ];
  it('the thumbnail is the column wide (390 - 2 x 22) with its title line under it', () => {
    const d = homeV12Dims(390, 750, { top: 4, bottom: 52 });
    expect(d.heroW).toBeCloseTo(346, 5);
    expect(d.heroH).toBeCloseTo((346 * 9) / 16, 5);
    expect(d.figH).toBeCloseTo(d.heroH + 30, 5);
    expect(d.captionTop).toBeCloseTo(d.heroH + 9, 5);
    expect(d.ctaH).toBe(44);
    expect(d.fsS).toBe(1);
  });
  it('on every phone size nothing goes under the menu (regression: 360 x 560, 375 x 553)', () => {
    for (const [w, h] of SIZES) {
      const d = homeV12Dims(w, h, { top: 4, bottom: 52 });
      expect(d.over, w + 'x' + h).toBe(0);
      expect(used(d), w + 'x' + h).toBeLessThanOrEqual(h - 4 - 52 + 2);
    }
  });
  it('the height left over is shared by the same weights: the gaps keep their order', () => {
    for (const [w, h] of SIZES) {
      const d = homeV12Dims(w, h, { top: 4, bottom: 52 });
      expect(d.headGap, w + 'x' + h).toBeLessThanOrEqual(d.gapT + 2);
      expect(d.gapT, w + 'x' + h).toBeLessThanOrEqual(d.ctaGap);
      expect(d.ctaGap, w + 'x' + h).toBeLessThanOrEqual(d.thumbGap);
    }
    const tall = homeV12Dims(390, 750, { top: 4, bottom: 52 });
    const taller = homeV12Dims(390, 850, { top: 4, bottom: 52 });
    // 100 px more height: every gap grows, by its weight (22 : 10 : 29 : 50 of 111)
    expect(taller.gapT - tall.gapT).toBe(20);
    expect(taller.headGap - tall.headGap).toBe(9);
    expect(taller.ctaGap - tall.ctaGap).toBe(26);
    expect(taller.thumbGap - tall.thumbGap).toBe(45);
  });
  it('short of height: headline a little, gaps, headline to its smallest, then the thumbnail (width kept)', () => {
    const mid = homeV12Dims(390, 663, { top: 4, bottom: 52 });
    expect(mid.fsS).toBe(0.85);
    expect(mid.thumbGap).toBeGreaterThan(14);
    expect(mid.heroH).toBeCloseTo((346 * 9) / 16, 5);
    const low = homeV12Dims(360, 560, { top: 4, bottom: 52 });
    expect(low.fsS).toBe(0.72);
    expect(low.heroW).toBe(316);
    expect(low.heroH).toBeLessThan((316 * 9) / 16);
    expect(low.heroH).toBeGreaterThanOrEqual(316 * 0.38);
    expect([low.gapT, low.headGap, low.ctaGap, low.thumbGap]).toEqual([6, 8, 12, 14]);
  });
});

describe('neighbourWithPage (page swipe, not round again)', () => {
  const cells = ['a', 'b', 'c', 'd'];
  const pages = { a: 1, c: 1, d: 1 };
  it('skips domains without a page and stops at the ends', () => {
    expect(neighbourWithPage(cells, pages, 'a', 1)).toBe('c');
    expect(neighbourWithPage(cells, pages, 'c', -1)).toBe('a');
    expect(neighbourWithPage(cells, pages, 'a', -1)).toBeNull();
    expect(neighbourWithPage(cells, pages, 'd', 1)).toBeNull();
    expect(neighbourWithPage(cells, pages, 'b', 1)).toBeNull();
  });
});

describe('citationNear (video -> article)', () => {
  it('the line whose cited second is the latest at or before t; before all = the first', () => {
    expect(citationNear(PAGE, A, 230)?.sentence.text).toBe('첫 문장이다.');
    expect(citationNear(PAGE, A, 300)?.sentence.text).toBe('셋째 문장이다.');
    expect(citationNear(PAGE, A, 10)?.sentence.text).toBe('첫 문장이다.');
    expect(citationNear(PAGE, 'zzzzzzzzzzz', 10)).toBeNull();
  });
});

describe('AppNav', () => {
  const draw = (o: Partial<Parameters<typeof AppNav>[0]> = {}) => {
    const p = {
      active: 'home' as const,
      canRead: true,
      safeBottom: 0,
      onHome: vi.fn(),
      onArticle: vi.fn(),
      onVideo: vi.fn(),
      onProfile: vi.fn(),
      avatar: <span />,
      ...o,
    };
    render(<AppNav {...p} />);
    return p;
  };
  it('marks the screen on top; each item goes to its screen', () => {
    const p = draw();
    expect(screen.getByTestId('mf-nav-home').hasAttribute('data-on')).toBe(true);
    expect(screen.getByTestId('mf-nav-article').hasAttribute('data-on')).toBe(false);
    fireEvent.click(screen.getByTestId('mf-nav-article'));
    fireEvent.click(screen.getByTestId('mf-nav-video'));
    fireEvent.click(screen.getByTestId('mf-nav-profile'));
    expect(p.onArticle).toHaveBeenCalledTimes(1);
    expect(p.onVideo).toHaveBeenCalledTimes(1);
    expect(p.onProfile).toHaveBeenCalledTimes(1);
  });
  it('dark only when asked (the video feed is on the paper ground, 2026-12-10); article and video faint without a brief; hidden while reading down', () => {
    draw({ active: 'video', canRead: false, hidden: true });
    expect(screen.getByTestId('mf-nav').hasAttribute('data-dark')).toBe(false);
    cleanup();
    draw({ active: 'video', dark: true });
    expect(screen.getByTestId('mf-nav').hasAttribute('data-dark')).toBe(true);
    cleanup();
    draw({ active: 'video', canRead: false, hidden: true });
    expect(screen.getByTestId('mf-nav').hasAttribute('data-hidden')).toBe(true);
    expect((screen.getByTestId('mf-nav-article') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('mf-nav-home') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('SavedScreen (12d)', () => {
  const items: SavedItem[] = [
    {
      cell: '기술/개발',
      date: '2026-11-25',
      domainTitle: '기술·개발',
      headline: 'H1',
      saved: true,
    },
    {
      cell: '재테크/투자',
      date: '2026-11-24',
      domainTitle: '재테크',
      headline: null,
      saved: false,
    },
  ];
  it('rows with domain, date and headline; the count is the saved ones; open and unsave', () => {
    const onOpen = vi.fn();
    const onSave = vi.fn();
    render(
      <SavedScreen
        frame={FRAME}
        today="2026-11-25"
        items={items}
        loading={false}
        gapTop={14}
        onOpen={onOpen}
        onSave={onSave}
      />
    );
    expect(screen.getByTestId('mf-saved-n').textContent).toBe('1');
    const rows = screen.getAllByTestId('mf-saved-row');
    expect(rows[0]!.textContent).toContain('기술·개발');
    expect(rows[0]!.textContent).toContain('오늘 · 11월 25일');
    expect(rows[0]!.textContent).toContain('H1');
    fireEvent.click(rows[0]!.querySelector('.mf-saved-open')!);
    expect(onOpen).toHaveBeenCalledWith(items[0]);
    const marks = screen.getAllByTestId('mf-saved-mark');
    fireEvent.click(marks[0]!);
    expect(onSave).toHaveBeenCalledWith(items[0], false);
    fireEvent.click(marks[1]!);
    expect(onSave).toHaveBeenCalledWith(items[1], true);
    // a headline not read yet cannot be opened
    expect((rows[1]!.querySelector('.mf-saved-open') as HTMLButtonElement).disabled).toBe(true);
  });
  it('nothing saved: says where they come from', () => {
    render(
      <SavedScreen
        frame={FRAME}
        today="2026-11-25"
        items={[]}
        loading={false}
        gapTop={14}
        onOpen={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(screen.getByTestId('mf-saved-empty')).toBeTruthy();
  });
});

describe('the account sheet: 저장한 헤드라인 (12b)', () => {
  it('the count; a tap closes the sheet and opens the list', () => {
    const onOpen = vi.fn();
    render(
      <AccountSheet
        account={{ name: 'n', email: 'e', onLogout: vi.fn() }}
        where={{ screen: 'home' }}
        onClose={vi.fn()}
        saved={{ count: 3, onOpen }}
      />
    );
    const row = screen.getByTestId('mf-acct-saved');
    expect(row.textContent).toContain('저장한 헤드라인');
    expect(row.textContent).toContain('3');
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('the article top player (design v12 기사)', () => {
  const draw = (extra: Partial<Parameters<typeof PageWithWatch>[0]> = {}) =>
    render(
      <PageWithWatch
        frame={FRAME}
        page={PAGE}
        domainTitle="기술·개발"
        order={[]}
        others={[]}
        today="2026-11-25"
        back={{ label: '홈', onBack: vi.fn() }}
        onPast={vi.fn()}
        loadCards={() => new Promise(() => undefined)}
        sound={false}
        onSound={() => undefined}
        onJudge={() => undefined}
        dock
        bare
        {...extra}
      />
    );
  it('a sentence docks its video at the top, no sheet under the article, no top bar', () => {
    draw();
    expect(screen.queryByTestId('mf-page-home')).toBeNull();
    fireEvent.click(screen.getAllByTestId('mf-page-sent')[0]!);
    expect(screen.getByTestId('mf-dock')).toBeTruthy();
    expect(screen.queryByTestId('mf-src-sheet')).toBeNull();
    expect(screen.getByTestId('src-player').getAttribute('data-video')).toBe(A);
    expect(screen.getByTestId('src-player').getAttribute('data-t')).toBe('200');
    expect(screen.getByTestId('mf-dock-at').textContent).toBe('채널A · 3:20');
    fireEvent.click(screen.getByTestId('mf-dock-close'));
    expect(screen.queryByTestId('mf-dock')).toBeNull();
  });
  it('the full view goes to the app video screen at the player second', async () => {
    const onVideo = vi.fn();
    draw({ onVideo });
    fireEvent.click(screen.getAllByTestId('mf-page-sent')[2]!);
    fireEvent.click(screen.getByTestId('mf-dock-full'));
    // the player's history entry goes first; then the video screen
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(onVideo).toHaveBeenCalledWith(A, 321);
  });
  it('back from the video screen: the line citing it near the second, docked there', async () => {
    const onDock = vi.fn();
    draw({ cue: { key: 1, videoId: A, t: 280 }, onDock });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(screen.getByTestId('mf-dock')).toBeTruthy();
    expect(screen.getByTestId('src-player').getAttribute('data-t')).toBe('280');
    const lit = document.querySelector('.mf-page-sent[data-lit]');
    expect(lit?.textContent).toContain('셋째 문장이다.');
    expect(onDock).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: A }));
  });
});

describe('the article under the docked player (regression 2026-12-05, stg E2E)', () => {
  it('the v12 article is not the screen high (mf.css gives .mf-page 100dvh)', () => {
    const css = readFileSync('src/features/morning-feed/watch-page.css', 'utf8');
    expect(css).toMatch(/\.mf-page\[data-bare\] \{\s*height: auto;/);
  });
});

describe('the persona picture in the menu (regression 2026-12-06, 잘림)', () => {
  it('the figure (62 px elsewhere) is sized to the 30 px circle', () => {
    const css = readFileSync('src/features/morning-feed/app-nav.css', 'utf8');
    expect(css).toMatch(/\.mf-nav-av \.mf-persona-fig \{\s*width: 100%;\s*height: 100%;/);
  });
});
