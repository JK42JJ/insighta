import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MorningHomePages, MorningPage } from '@/features/morning-cards/api';

/*
 * Which screens a reader gets (WO-2026-12-18-edition-app): the edition app when there is a brief
 * to read, the earlier screens at ?view=classic, and the earlier empty state without a brief.
 */

vi.mock('@/features/morning-feed/watch-home-fonts', () => ({
  ensureHomeFonts: () => undefined,
  loadBriefFonts: () => undefined,
  waitHomeFonts: () => Promise.resolve('late'),
  FONT_WAIT_MS: 1500,
}));
vi.mock('@/features/auth/model/useAuth', () => ({
  useAuth: () => ({
    userName: '참여자',
    userEmail: 'p@example.com',
    userAvatar: null,
    signOut: () => Promise.resolve(),
  }),
}));
vi.mock('@/features/landing-intro', async (orig) => ({
  ...(await orig<typeof import('@/features/landing-intro')>()),
  useLandingArrival: () => undefined,
}));
const api = vi.hoisted(() => ({ start: null as unknown }));
vi.mock('@/features/morning-feed/watch-prefetch', () => ({
  takeWatchStart: () => Promise.resolve(api.start),
}));
vi.mock('@/features/morning-cards/api', async (orig) => ({
  ...(await orig<typeof import('@/features/morning-cards/api')>()),
  fetchTestClock: () => Promise.resolve(null),
  fetchBriefPersona: () => Promise.resolve({ persona: 'general', offered: false }),
  fetchHeadlineSaves: () => Promise.resolve([]),
  fetchMorningPageList: () => Promise.resolve([]),
  fetchMorningPage: (domain: string, seen_date: string) =>
    Promise.resolve({ ...pageOf(domain, seen_date), feedback: null }),
  postUsageEvent: () => Promise.resolve(),
}));

import { MorningWatchLive } from '@/features/morning-feed/MorningWatchLive';
import { isClassicView } from '@/features/morning-feed/morning-view';
import { WATCH_ONB_SEEN_KEY } from '@/features/morning-feed/watch-design';

const TODAY = '2026-12-18';
const CELLS = [
  { label: '기술/개발', short: '기술·개발', dom: 0 },
  { label: '오늘 전체', short: '오늘 전체', dom: -1 },
];
function pageOf(domain: string, seen_date: string): MorningPage {
  return {
    domain,
    seen_date,
    headline: domain + ' 헤드라인',
    core: [{ text: '본문이다.', sources: [], para: 1 }],
    note: [],
    videos: [],
  };
}
const HOME: MorningHomePages = {
  current: pageOf('기술/개발', TODAY),
  lastDomain: null,
  others: [],
  goal: null,
  today: TODAY,
  cells: CELLS,
  experiment: false,
};

const mount = (): void => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MorningWatchLive />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
  localStorage.clear();
  localStorage.setItem(WATCH_ONB_SEEN_KEY, '1');
  api.start = [null, [], HOME];
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('isClassicView', () => {
  it('is true only for view=classic', () => {
    expect(isClassicView('?view=classic')).toBe(true);
    expect(isClassicView('?view=watch')).toBe(false);
    expect(isClassicView('')).toBe(false);
  });
});

describe('the screens a reader gets', () => {
  it('a reader with a brief gets the edition app', async () => {
    window.history.replaceState(null, '', '/morning-cards?view=watch');
    mount();
    await waitFor(() => expect(screen.getByTestId('ed-root')).toBeTruthy());
    expect(screen.getByTestId('ed-headline').textContent).toContain('기술/개발 헤드라인');
    expect(screen.queryByTestId('mf-watch-root')).toBeNull();
  });

  it('?view=classic keeps the earlier screens', async () => {
    window.history.replaceState(null, '', '/morning-cards?view=classic');
    mount();
    await waitFor(() => expect(screen.getByTestId('mf-watch-root')).toBeTruthy());
    expect(screen.queryByTestId('ed-root')).toBeNull();
  });

  it('without a brief the earlier empty state is shown', async () => {
    window.history.replaceState(null, '', '/morning-cards?view=watch');
    api.start = [null, [], { ...HOME, current: null }];
    mount();
    await waitFor(() => expect(screen.getByText('아직 준비된 브리프가 없습니다')).toBeTruthy());
    expect(screen.queryByTestId('ed-root')).toBeNull();
  });
});
