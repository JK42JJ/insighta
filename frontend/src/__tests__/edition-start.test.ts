import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MorningHomePages, MorningPage } from '@/features/morning-cards/api';

const api = vi.hoisted(() => ({
  fetchMorningPage: vi.fn(),
  fetchMorningPagesHome: vi.fn(),
  fetchWatchToday: vi.fn(),
  fetchMorningFeedHistory: vi.fn(),
}));
vi.mock('@/features/morning-cards/api', async (orig) => ({
  ...(await orig<typeof import('@/features/morning-cards/api')>()),
  ...api,
}));

import {
  atMost,
  readEdition,
  startEdition,
  takeEdition,
  warmStills,
} from '@/features/edition/edition-start';
import { startReaderEarly, takeWatchStart } from '@/features/morning-feed/watch-prefetch';

const page = (domain: string): MorningPage => ({
  domain,
  seen_date: '2026-12-20',
  headline: domain + ' 헤드라인',
  core: [],
  note: [],
  videos: ['a', 'b', 'c', 'd'].map((x) => ({
    video_id: domain + x,
    title: '',
    channel: '',
    useful_for: '',
  })),
  feedback: null,
});
const TECH = page('기술');
const HOME: MorningHomePages = {
  current: TECH,
  lastDomain: TECH.domain,
  others: [
    { domain: '건강', seen_date: '2026-12-20', headline: '' },
    { domain: '학습', seen_date: '2026-12-20', headline: '' },
  ],
  today: '2026-12-20',
  cells: [{ label: '기술', short: '기술', dom: 0 }],
  experiment: false,
};

/** Every still asked for, and a way to say it has loaded. */
let asked: Array<{ src: string; onload: null | (() => void); onerror: null | (() => void) }> = [];
const RealImage = globalThis.Image;

beforeEach(() => {
  asked = [];
  class FakeImage {
    onload: null | (() => void) = null;
    onerror: null | (() => void) = null;
    naturalWidth = 320;
    private url = '';
    set src(v: string) {
      this.url = v;
      asked.push(this as unknown as (typeof asked)[number]);
    }
    get src(): string {
      return this.url;
    }
  }
  vi.stubGlobal('Image', FakeImage);
  api.fetchMorningPage.mockImplementation((cell: string) => Promise.resolve(page(cell)));
});
afterEach(() => {
  vi.stubGlobal('Image', RealImage);
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('edition-start', () => {
  it('reads the three stills at the head of a brief and is ready when the first has loaded', async () => {
    let ready = false;
    void warmStills(TECH, false).then(() => (ready = true));
    expect(asked.map((a) => a.src)).toEqual(
      ['기술a', '기술b', '기술c'].map((id) => expect.stringContaining(id + '/mqdefault'))
    );
    await Promise.resolve();
    expect(ready).toBe(false);
    asked[0]!.onload!();
    await vi.waitFor(() => expect(ready).toBe(true));
  });

  it('a still that cannot be read does not hold the screen', async () => {
    const p = warmStills(TECH, false);
    asked[0]!.onerror!();
    await expect(p).resolves.toBeUndefined();
  });

  it('reads every other brief of the home at once and keeps them for the screen', async () => {
    const { cache } = readEdition(HOME);
    expect(api.fetchMorningPage.mock.calls.map((c) => c[0])).toEqual(['건강', '학습']);
    expect(cache.peek('기술', '2026-12-20')).toBe(TECH);
    await vi.waitFor(() =>
      expect(cache.peek('학습', '2026-12-20')?.headline).toBe('학습 헤드라인')
    );
    // the stills of the briefs that came are asked for as well
    await vi.waitFor(() => expect(asked.some((a) => a.src.includes('학습a/mqdefault'))).toBe(true));
  });

  it('after a change of persona the brief the reader is on decides when the screen is ready', async () => {
    const { ready } = readEdition(HOME, '건강');
    let done = false;
    void ready.then(() => (done = true));
    await vi.waitFor(() => expect(asked.some((a) => a.src.includes('건강a/mqdefault'))).toBe(true));
    expect(done).toBe(false);
    asked.find((a) => a.src.includes('건강a/mqdefault'))!.onload!();
    await vi.waitFor(() => expect(done).toBe(true));
  });

  it('while the app starts only the briefs and the three small stills of the first brief are asked for', async () => {
    startEdition(HOME);
    const cache = takeEdition(HOME)!;
    await vi.waitFor(() => expect(cache.peek('학습', '2026-12-20')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 20));
    expect(asked.map((a) => a.src)).toEqual(
      ['기술a', '기술b', '기술c'].map((id) => expect.stringContaining(id + '/mqdefault'))
    );
  });

  it('the reads started for a home are taken once, by that home only', () => {
    startEdition(HOME);
    expect(takeEdition({ ...HOME })).toBeUndefined();
    startEdition(HOME);
    expect(takeEdition(HOME)).toBeTruthy();
    expect(takeEdition(HOME)).toBeUndefined();
  });

  it('a wait ends at its limit however long the read takes', async () => {
    vi.useFakeTimers();
    let done = false;
    void atMost(new Promise(() => undefined), 900).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(899);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(done).toBe(true);
    vi.useRealTimers();
  });
});

describe('startReaderEarly', () => {
  it('asks nothing for a visitor who is not signed in, on a test screen or on another address', () => {
    expect(startReaderEarly({ pathname: '/morning-cards', search: '' })).toBe(false);
    window.localStorage.setItem('sb-abc-auth-token', '{}');
    expect(startReaderEarly({ pathname: '/', search: '' })).toBe(false);
    expect(
      startReaderEarly({ pathname: '/morning-cards', search: '?fixture=1&view=edition' })
    ).toBe(false);
    expect(startReaderEarly({ pathname: '/morning-cards', search: '?view=deck' })).toBe(false);
    expect(api.fetchMorningPagesHome).not.toHaveBeenCalled();
  });

  it("for a signed-in reader the home's briefs and the other briefs are asked for at once", async () => {
    window.localStorage.setItem('sb-abc-auth-token', '{}');
    api.fetchMorningPagesHome.mockResolvedValue(HOME);
    expect(startReaderEarly({ pathname: '/morning-cards', search: '' })).toBe(true);
    expect(api.fetchMorningPagesHome).toHaveBeenCalledTimes(1);
    const [, , pages] = await takeWatchStart();
    expect(pages).toBe(HOME);
    // the screen's own read was not needed, and the day's other briefs are under way
    expect(api.fetchMorningPagesHome).toHaveBeenCalledTimes(1);
    expect(api.fetchMorningPage).toHaveBeenCalledTimes(2);
    expect(takeEdition(HOME)).toBeTruthy();
  });
});
