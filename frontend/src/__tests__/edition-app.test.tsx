import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MorningHomePages, MorningPage } from '@/features/morning-cards/api';

/*
 * The edition app (WO-2026-12-18-edition-app, laid out again in WO-2026-12-19-edition-usability):
 * what a reader sees and what is recorded, on stored briefs. The YouTube player is replaced: it
 * needs a browser. Where things sit on the screen is checked in a browser (ux-scenarios).
 */

const api = vi.hoisted(() => ({
  postUsageEvent: vi.fn(() => Promise.resolve()),
  postHeadlineSave: vi.fn(() => Promise.resolve()),
  postBriefFeedback: vi.fn(() => Promise.resolve({})),
  fetchHeadlineSaves: vi.fn(() =>
    Promise.resolve([] as Array<{ cell: string; seen_date: string }>)
  ),
  record: vi.fn(),
  shareToKakao: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('@/features/morning-cards/api', async (orig) => ({
  ...(await orig<typeof import('@/features/morning-cards/api')>()),
  postUsageEvent: api.postUsageEvent,
  postHeadlineSave: api.postHeadlineSave,
  postBriefFeedback: api.postBriefFeedback,
  fetchHeadlineSaves: api.fetchHeadlineSaves,
}));
vi.mock('@/features/morning-feed/brief-events', () => ({ recordBriefEvent: api.record }));
vi.mock('@/features/morning-feed/kakao-share', () => ({ shareToKakao: api.shareToKakao }));
vi.mock('@/features/morning-feed/SourcePlayer', () => ({
  SourcePlayer: (p: { target: { videoId: string; t: number } }) => (
    <div data-testid="player" data-video={p.target.videoId} data-t={p.target.t} />
  ),
}));

import { EditionApp, type EditionAppProps } from '@/features/edition/EditionApp';
import { SAVED_LINES_KEY } from '@/features/edition/use-saved-lines';
import {
  keepPlace,
  READ_PLACE_KEY,
  READ_RECORD_KEY,
  readPlaces,
} from '@/features/edition/use-read-record';
import { createBriefCache } from '@/features/morning-feed/brief-cache';
import { BRIEF_PERSONA_COPY, type BriefPersonaView } from '@/features/morning-feed/brief-persona';

const TODAY = '2026-12-18';
const CELLS = [
  { label: '기술/개발', short: '기술·개발', dom: 0 },
  { label: '오늘 전체', short: '오늘 전체', dom: -1 },
  { label: '건강/피트니스', short: '건강', dom: 0 },
  { label: '창작/예술', short: '창작', dom: 0 },
];

const brief = (domain: string, headline: string, withLengths: boolean): MorningPage => ({
  domain,
  seen_date: '2026-12-17',
  headline,
  core: [
    { text: headline + ' 첫 문장이다.', sources: [{ video_id: domain + '1', t: 300 }], para: 1 },
    { text: '둘째 문장이다.', sources: [{ video_id: domain + '2', t: 0 }], para: 2 },
  ],
  note: [
    {
      heading: '덧붙임',
      paragraphs: [{ text: '덧붙이는 말이다.', sources: [{ video_id: domain + '1', t: 340 }] }],
    },
  ],
  videos: [
    {
      video_id: domain + '1',
      title: '영상 하나',
      channel: '채널 하나',
      useful_for: '',
      ...(withLengths ? { duration_sec: 600 } : {}),
    },
    {
      video_id: domain + '2',
      title: '영상 둘',
      channel: '채널 둘',
      useful_for: '',
      ...(withLengths ? { duration_sec: 1200 } : {}),
    },
  ],
  feedback: null,
});

const TECH = brief('기술/개발', '기술 헤드라인', true);
const HEALTH = brief('건강/피트니스', '건강 헤드라인', false);

function mount(
  over: {
    read?: (cell: string, date: string) => Promise<MorningPage | null>;
    persona?: BriefPersonaView;
    app?: Partial<EditionAppProps>;
  } = {}
) {
  const home: MorningHomePages = {
    current: TECH,
    lastDomain: TECH.domain,
    others: [{ domain: HEALTH.domain, seen_date: HEALTH.seen_date, headline: HEALTH.headline }],
    today: TODAY,
    cells: CELLS,
    experiment: false,
  };
  const read =
    over.read ??
    ((cell: string) =>
      Promise.resolve(cell === HEALTH.domain ? HEALTH : cell === TECH.domain ? TECH : null));
  const logout = vi.fn();
  const view = render(
    <EditionApp
      cells={CELLS}
      home={home}
      today={TODAY}
      account={{ name: '참여자', email: 'p@example.com', onLogout: logout }}
      cache={createBriefCache(read)}
      persona={over.persona}
      {...over.app}
    />
  );
  return { ...view, logout };
}

const covers = (): HTMLElement[] => screen.getAllByTestId('ed-cover');
const coverOf = (cell: string): HTMLElement => covers().find((c) => c.dataset.cell === cell)!;
/** The people's sheet is up (a sheet on its way down is still in the page for a moment). */
const sheetIsOpen = (): boolean =>
  screen.queryByTestId('ed-sheet')?.getAttribute('data-state') === 'open';
const kinds = (name: string): unknown[][] => api.record.mock.calls.filter((c) => c[0] === name);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/morning-cards?view=watch');
  Object.values(api).forEach((f) => f.mockClear());
  api.fetchHeadlineSaves.mockResolvedValue([]);
  api.shareToKakao.mockResolvedValue(true);
});
afterEach(() => cleanup());

describe('today: one page per field', () => {
  it('draws one page per field with a brief and none for a field without', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(covers().map((c) => c.dataset.cell)).toEqual(['기술/개발', '건강/피트니스']);
    expect(within(coverOf('기술/개발')).getByTestId('ed-headline').textContent).toContain(
      '기술 헤드라인'
    );
  });

  it('a page starts with the stills of its videos, the headline and what it was made from, and the text follows on the same page', async () => {
    mount();
    const page = await waitFor(() => coverOf('기술/개발'));
    const kids = [...page.querySelector('.ed-art-body')!.children].map(
      (c) => c.getAttribute('data-testid') ?? c.className.split(' ')[0]
    );
    expect(kids.slice(0, 5)).toEqual([
      'ed-art-hint',
      'ed-art-kicker',
      'ed-headline',
      'ed-facts-row',
      'ed-para',
    ]);
    // the row of fields above names the field: the page does not say it again
    expect(page.querySelector('.ed-badge')).toBeNull();
    // nothing has to be opened to read
    expect(screen.queryByTestId('ed-read')).toBeNull();
    const frames = [...within(page).getByTestId('ed-art-hint').querySelectorAll('i')];
    expect(frames).toHaveLength(2);
    expect(frames.every((f) => f.querySelectorAll('img').length === 1)).toBe(true);
  });

  it('says what the brief was made from: the videos, their length when every one has it, the reading time', async () => {
    mount();
    const page = await waitFor(() => coverOf('기술/개발'));
    expect(within(page).getByTestId('ed-facts').textContent).toContain(
      '영상 2편 · 30분을 1분에 읽습니다.'
    );
    expect(within(page).getByTestId('ed-sources').textContent).toContain(
      '문장 3개 모두 영상 출처가 있습니다'
    );
  });

  it('writes no made-up minutes when a video has no stored length', async () => {
    mount();
    const facts = await waitFor(() => within(coverOf('건강/피트니스')).getByTestId('ed-facts'));
    expect(facts.querySelector('b')!.textContent).toBe('영상 2편');
    expect(facts.textContent).toContain('영상 2편을 1분에 읽습니다.');
  });

  it("a page writes its brief's day only when it is not today: no date is written twice on a screen", async () => {
    // the briefs are of 12-17 and today is 12-18: the day they came out is written
    mount();
    const page = await waitFor(() => coverOf('기술/개발'));
    expect(within(page).getByTestId('ed-art-day').textContent).toBe(
      '오늘 새 글이 없어 12.17 목 글을 보여 줍니다'
    );
    cleanup();
    // read on the day they came out, the top's date is the only one
    mount({ app: { today: '2026-12-17' } });
    const same = await waitFor(() => coverOf('기술/개발'));
    expect(within(same).queryByTestId('ed-art-day')).toBeNull();
    expect(screen.getByTestId('ed-topbar').textContent).toContain('12.17 목');
    expect(screen.getByTestId('ed-tab-cover').textContent!.split('12.17 목')).toHaveLength(2);
  });

  it("no word of the screens is a made-up one: the day's briefs are not an edition, a persona is not an eye", async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(within(coverOf('건강/피트니스')).getByTestId('ed-next-card'));
    await waitFor(() => screen.getByTestId('ed-end'));
    expect(screen.getByTestId('ed-root').textContent).not.toMatch(
      /오늘 판|다음 판|눈으로|관점|맞춤/
    );
  });

  it('draws nothing until the first page has its brief', async () => {
    window.localStorage.setItem(
      READ_RECORD_KEY,
      JSON.stringify({ keys: ['기술/개발|2026-12-17'], days: {} })
    );
    let give: (p: MorningPage) => void = () => undefined;
    mount({
      read: (cell) =>
        cell === HEALTH.domain
          ? new Promise<MorningPage>((r) => (give = r))
          : Promise.resolve(TECH),
    });
    // the first unread field is 건강, whose brief is still on its way
    expect(screen.queryByTestId('ed-root')).toBeNull();
    expect(screen.getByTestId('ed-boot')).toBeTruthy();
    await act(async () => give(HEALTH));
    await waitFor(() => expect(screen.getByTestId('ed-root')).toBeTruthy());
  });

  it('records the home opening and the field shown', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(api.postUsageEvent).toHaveBeenCalledWith({ kind: 'home_open' });
    expect(kinds('headline_view')[0]![1]).toEqual({ cell: '기술/개발', seenDate: '2026-12-17' });
  });

  it('going on from the first screen records the brief as opened, once', async () => {
    mount();
    const art = within(await waitFor(() => coverOf('기술/개발'))).getByTestId('ed-article');
    expect(api.postUsageEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'brief_open' })
    );
    art.scrollTop = 120;
    fireEvent.scroll(art);
    await waitFor(() =>
      expect(api.postUsageEvent).toHaveBeenCalledWith({
        kind: 'brief_open',
        cell: '기술/개발',
        date: '2026-12-17',
      })
    );
    expect(kinds('headline_select')[0]![1]).toMatchObject({ value: 'scroll' });
    art.scrollTop = 300;
    fireEvent.scroll(art);
    await new Promise((r) => setTimeout(r, 40));
    expect(kinds('headline_select')).toHaveLength(1);
  });

  it('the top gives its room to the text with the menu while the reader moves down, and comes back on a move up', async () => {
    mount();
    const art = within(await waitFor(() => coverOf('기술/개발'))).getByTestId('ed-article');
    Object.defineProperty(art, 'scrollHeight', { configurable: true, value: 3000 });
    Object.defineProperty(art, 'clientHeight', { configurable: true, value: 700 });
    const top = screen.getByTestId('ed-top');
    const menu = screen.getByTestId('ed-chrome');
    expect(top.hasAttribute('data-slim')).toBe(false);
    for (const y of [200, 400]) {
      art.scrollTop = y;
      fireEvent.scroll(art);
      await new Promise((r) => setTimeout(r, 30));
    }
    await waitFor(() => expect(top.hasAttribute('data-slim')).toBe(true));
    expect(menu.hasAttribute('data-slim')).toBe(true);
    // the logo row and the row of fields are in the part that goes
    expect(within(top).getByTestId('ed-topbar')).toBeTruthy();
    expect(within(top).getByTestId('ed-ftabs')).toBeTruthy();
    art.scrollTop = 300;
    fireEvent.scroll(art);
    await waitFor(() => expect(top.hasAttribute('data-slim')).toBe(false));
    expect(menu.hasAttribute('data-slim')).toBe(false);
  });

  it('briefs read before the screen was drawn are there at the first paint', async () => {
    const cache = createBriefCache(() => Promise.resolve(HEALTH));
    await cache.load(HEALTH.domain, HEALTH.seen_date);
    mount({ app: { cache } });
    // no wait: both pages have their headline in the first render
    expect(within(coverOf('건강/피트니스')).getByTestId('ed-headline').textContent).toBe(
      HEALTH.headline
    );
  });

  it('one row names the fields with a brief, marks the one on screen and goes to any of them', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    const tabs = [...screen.getByTestId('ed-ftabs').querySelectorAll('button')];
    expect(tabs.map((t) => t.textContent)).toEqual(['기술·개발', '건강']);
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    fireEvent.click(tabs[1]!);
    expect(kinds('field_switch')[0]![1]).toMatchObject({
      from: '기술/개발',
      to: '건강/피트니스',
      value: 'turn',
    });
    expect(screen.getByTestId('ed-ftab-1').getAttribute('aria-selected')).toBe('true');
    // where the reader is and the way to the next field are this one row: no second place says it
    expect(screen.queryByTestId('ed-next')).toBeNull();
    expect(screen.queryByTestId('ed-bar')).toBeNull();
    expect(coverOf('건강/피트니스').querySelector('.ed-badge')).toBeNull();
  });

  it('going to another field by its tab does not count a field as read', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-ftab-1'));
    expect(window.localStorage.getItem(READ_RECORD_KEY)).toBeNull();
    expect(screen.getByTestId('ed-ftab-1').hasAttribute('data-read')).toBe(false);
  });

  it('the block at the end of a text counts the field as read and goes on', async () => {
    mount();
    const first = await waitFor(() => coverOf('기술/개발'));
    expect(within(first).getByTestId('ed-next-card').textContent).toContain('건강 헤드라인');
    fireEvent.click(within(first).getByTestId('ed-next-card'));
    const rec = JSON.parse(window.localStorage.getItem(READ_RECORD_KEY)!) as { keys: string[] };
    expect(rec.keys).toEqual(['기술/개발|2026-12-17']);
    const last = within(coverOf('건강/피트니스')).getByTestId('ed-next-card');
    expect(last.textContent).toContain('오늘의 마지막 분야입니다');
    fireEvent.click(last);
    const end = await waitFor(() => screen.getByTestId('ed-end'));
    expect(end.querySelector('.ed-end-big b')!.textContent!.replace(/\s/g, '')).toBe('2/2');
    expect(end.textContent).toContain('오늘 브리프를 다 읽었습니다');
    // the lengths together are written only when every brief has them: 건강 has none
    expect(within(end).getByTestId('ed-end-sum').querySelector('b')!.textContent).toBe('영상 4편');
  });

  it('saves and unsaves a headline beside it, and puts it back when the server refuses', async () => {
    mount();
    const page = await waitFor(() => coverOf('기술/개발'));
    const mark = within(page).getByTestId('ed-save');
    fireEvent.click(mark);
    expect(mark.getAttribute('aria-pressed')).toBe('true');
    expect(api.postHeadlineSave).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      on: true,
    });
    expect(kinds('headline_save')[0]![1]).toMatchObject({ value: 'on' });
    api.postHeadlineSave.mockRejectedValueOnce(new Error('no'));
    fireEvent.click(within(page).getByTestId('ed-save'));
    await waitFor(() =>
      expect(within(page).getByTestId('ed-save').getAttribute('aria-pressed')).toBe('true')
    );
  });

  it('sends the brief to KakaoTalk with its own address', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(within(coverOf('기술/개발')).getByTestId('ed-share'));
    await waitFor(() => expect(kinds('share')).toHaveLength(1));
    const sent = (
      api.shareToKakao.mock.calls[0] as unknown as [{ url: string; headline: string }]
    )[0];
    expect(sent.headline).toBe('기술 헤드라인');
    expect(sent.url).toContain('cell=' + encodeURIComponent('기술/개발'));
    expect(sent.url).toContain('date=2026-12-17');
    expect(kinds('share')[0]![1]).toMatchObject({ value: 'kakao' });
  });

  it('a field left part-way in the visit is at the place it was left', async () => {
    keepPlace('기술/개발|2026-12-17', 400);
    mount();
    const art = within(await waitFor(() => coverOf('기술/개발'))).getByTestId('ed-article');
    expect(art.scrollTop).toBe(400);
  });

  it('opens at the field it is asked for and says what it is told to', async () => {
    mount({ app: { startCell: '건강/피트니스', arrived: '직장인에게 맞춘 글입니다' } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.getByTestId('ed-ftab-1').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('ed-toast').textContent).toContain('직장인');
  });
});

describe('where a brief was left', () => {
  it('is kept per brief for the visit and dropped at the top or the end', () => {
    expect(readPlaces()).toEqual({});
    keepPlace('a|2026-12-17', 321.6);
    keepPlace('b|2026-12-17', 10);
    expect(readPlaces()).toEqual({ 'a|2026-12-17': 322, 'b|2026-12-17': 10 });
    keepPlace('a|2026-12-17', 0);
    expect(readPlaces()).toEqual({ 'b|2026-12-17': 10 });
    window.sessionStorage.setItem(READ_PLACE_KEY, 'not json');
    expect(readPlaces()).toEqual({});
  });
});

describe('brief', () => {
  const openFirst = async (): Promise<HTMLElement> => {
    mount();
    const page = await waitFor(() => coverOf('기술/개발'));
    return within(page).getByTestId('ed-article');
  };

  it('marks each source with its video number only, and ends with the reaction, the next field and the sources', async () => {
    const art = await openFirst();
    // the number of the video, no time in the text
    expect([...art.querySelectorAll('.ed-ref')].map((c) => c.textContent)).toEqual(['1', '2', '1']);
    expect(within(art).getByTestId('ed-facts').textContent).toContain('문장 끝의 숫자');
    expect(within(art).getByText('덧붙임')).toBeTruthy();
    const sources = within(art).getByTestId('ed-sources');
    expect(sources.textContent).toContain('근거 영상 2편');
    const kids = [...art.querySelector('.ed-art-body')!.children].map(
      (c) => c.getAttribute('data-testid') ?? c.className.split(' ')[0]
    );
    expect(kids.slice(-4)).toEqual(['ed-react', 'ed-end-acts', 'ed-next-card', 'ed-sources']);
    // the headline is kept from the end of the text as well
    fireEvent.click(within(art).getByTestId('ed-save-end'));
    expect(api.postHeadlineSave).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      on: true,
    });
    expect(within(art).getByTestId('ed-save').getAttribute('aria-pressed')).toBe('true');
  });

  it('a source mark docks the player at that second and marks the sentence', async () => {
    const art = await openFirst();
    expect(screen.queryByTestId('ed-dock')).toBeNull();
    fireEvent.click(art.querySelectorAll('.ed-ref')[0]!);
    const player = await waitFor(() => screen.getByTestId('player'));
    expect(player.getAttribute('data-video')).toBe('기술/개발1');
    expect(player.getAttribute('data-t')).toBe('300');
    expect(art.querySelector('.ed-sent[data-on]')!.textContent).toContain('첫 문장이다.');
    expect(art.querySelectorAll('.ed-ref[data-on]')).toHaveLength(1);
    expect(screen.getByTestId('ed-dock-at').textContent).toBe('영상 1 · 5:00 / 10:00 · 채널 하나');
    expect(kinds('sentence_tap')[0]![1]).toMatchObject({
      cell: '기술/개발',
      videoId: '기술/개발1',
      value: 'body',
    });
    // the mark plays; it does not offer to keep the sentence
    expect(screen.queryByTestId('ed-pill')).toBeNull();
    fireEvent.click(screen.getByTestId('ed-dock-close'));
    expect(screen.queryByTestId('ed-dock')).toBeNull();
    expect(art.querySelector('.ed-sent[data-on]')).toBeNull();
  });

  it('the video of a field stops when the reader goes to another field', async () => {
    const art = await openFirst();
    fireEvent.click(art.querySelectorAll('.ed-ref')[0]!);
    await waitFor(() => screen.getByTestId('player'));
    fireEvent.click(screen.getByTestId('ed-ftab-1'));
    await waitFor(() => expect(screen.queryByTestId('ed-dock')).toBeNull());
  });

  it('the video view uses the same player and lists the parts the brief uses', async () => {
    const art = await openFirst();
    fireEvent.click(art.querySelectorAll('.ed-ref')[0]!);
    await waitFor(() => screen.getByTestId('player'));
    fireEvent.click(screen.getByTestId('ed-dock-mode'));
    const video = await waitFor(() => screen.getByTestId('ed-video'));
    expect(screen.getAllByTestId('player')).toHaveLength(1);
    const parts = [...video.querySelectorAll('.ed-part')];
    expect(parts.map((x) => x.querySelector('b')!.textContent)).toEqual(['5:00', '5:40']);
    expect(kinds('video_full')[0]![1]).toMatchObject({ videoId: '기술/개발1', value: 'dock' });
    fireEvent.click(parts[1]!);
    await waitFor(() => expect(screen.getByTestId('player').getAttribute('data-t')).toBe('340'));
    fireEvent.click(screen.getByTestId('ed-dock-close'));
    expect(screen.queryByTestId('ed-dock')).toBeNull();
  });

  it('a video in the sources opens the video view at the first second the brief uses', async () => {
    const art = await openFirst();
    fireEvent.click(within(art).getAllByTestId('ed-src')[0]!);
    const player = await waitFor(() => screen.getByTestId('player'));
    expect(player.getAttribute('data-t')).toBe('300');
    expect(screen.getByTestId('ed-video')).toBeTruthy();
    expect(api.postUsageEvent).toHaveBeenCalledWith({
      kind: 'evidence_open',
      cell: '기술/개발',
      date: '2026-12-17',
      video_id: '기술/개발1',
      value: 'ledger',
    });
  });

  it('a reaction is stored once per choice', async () => {
    const art = await openFirst();
    fireEvent.click(within(art).getByTestId('ed-react-yes'));
    fireEvent.click(within(art).getByTestId('ed-react-yes'));
    expect(api.postBriefFeedback).toHaveBeenCalledTimes(1);
    expect(api.postBriefFeedback).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      value: 'useful',
    });
    expect(kinds('reaction')[0]![1]).toMatchObject({ value: 'useful' });
  });

  it('a saved brief of another day opens by itself, with the way back, save and share under it', async () => {
    const old: MorningPage = { ...TECH, seen_date: '2026-12-10', headline: '지난 헤드라인' };
    api.fetchHeadlineSaves.mockResolvedValue([{ cell: '기술/개발', seen_date: '2026-12-10' }]);
    mount({
      read: (cell, date) =>
        Promise.resolve(
          date === '2026-12-10'
            ? old
            : cell === HEALTH.domain
              ? HEALTH
              : cell === TECH.domain
                ? TECH
                : null
        ),
    });
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-saved'));
    fireEvent.click(screen.getByTestId('ed-saved-heads-tab'));
    const list = screen.getByTestId('ed-saved');
    await waitFor(() => expect(list.textContent).toContain('지난 헤드라인'));
    fireEvent.click(within(list).getByText('지난 헤드라인'));
    const push = await waitFor(() => screen.getByTestId('ed-push'));
    await waitFor(() => expect(push.querySelector('h2')!.textContent).toBe('지난 헤드라인'));
    expect(
      [...within(push).getByTestId('ed-bar').querySelectorAll('button')].map((b) =>
        b.getAttribute('data-testid')
      )
    ).toEqual(['ed-back', 'ed-art-save', 'ed-art-share']);
    // it is not one of today's fields: nothing follows it
    expect(within(push).queryByTestId('ed-next-card')).toBeNull();
    const picks = kinds('headline_select').map((c) => c[1] as { value: string });
    expect(picks[picks.length - 1]).toMatchObject({ cell: '기술/개발', value: 'saved' });
    vi.useFakeTimers();
    try {
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      act(() => {
        vi.advanceTimersByTime(400);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.queryByTestId('ed-push')).toBeNull();
  });

  it('a brief that cannot be read says so', async () => {
    mount({
      read: (cell) => (cell === TECH.domain ? Promise.resolve(TECH) : Promise.resolve(null)),
    });
    await waitFor(() =>
      expect(coverOf('건강/피트니스').textContent).toContain('브리프를 불러오지 못했습니다')
    );
  });
});

describe('sentences the reader keeps', () => {
  const clip = vi.fn((_: string) => Promise.resolve());
  beforeEach(() => {
    clip.mockClear();
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: clip },
      configurable: true,
    });
  });
  const pickFirst = async (): Promise<HTMLElement> => {
    mount();
    const art = within(await waitFor(() => coverOf('기술/개발'))).getByTestId('ed-article');
    fireEvent.click(art.querySelector('.ed-sent')!);
    return art;
  };

  it('a touch on a sentence offers to keep or copy it; kept, it is marked and stored with its source', async () => {
    const art = await pickFirst();
    const pill = screen.getByTestId('ed-pill');
    expect(art.querySelector('.ed-sent[data-on]')!.textContent).toContain('첫 문장이다.');
    fireEvent.click(within(pill).getByTestId('ed-line-keep'));
    expect(within(pill).getByTestId('ed-line-keep').getAttribute('aria-pressed')).toBe('true');
    expect(art.querySelector('.ed-sent[data-kept]')!.textContent).toContain('첫 문장이다.');
    const kept = JSON.parse(window.localStorage.getItem(SAVED_LINES_KEY)!) as Array<
      Record<string, unknown>
    >;
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      cell: '기술/개발',
      title: '기술·개발',
      date: '2026-12-17',
      headline: '기술 헤드라인',
      text: '기술 헤드라인 첫 문장이다.',
      videoId: '기술/개발1',
      t: 300,
      day: TODAY,
    });
    // once more lets it go
    fireEvent.click(within(pill).getByTestId('ed-line-keep'));
    expect(JSON.parse(window.localStorage.getItem(SAVED_LINES_KEY)!)).toEqual([]);
    expect(art.querySelector('.ed-sent[data-kept]')).toBeNull();
  });

  it('copies the sentence and says so; the same sentence touched again puts the offer away', async () => {
    const art = await pickFirst();
    fireEvent.click(screen.getByTestId('ed-line-copy'));
    expect(clip).toHaveBeenCalledWith('기술 헤드라인 첫 문장이다.');
    await waitFor(() =>
      expect(screen.getByTestId('ed-toast').textContent).toBe('문장을 복사했어요')
    );
    fireEvent.click(art.querySelector('.ed-sent')!);
    expect(screen.queryByTestId('ed-pill')).toBeNull();
  });

  it('the saved screen lists the kept sentences by span, copies them as text and opens one at its sentence', async () => {
    window.localStorage.setItem(
      SAVED_LINES_KEY,
      JSON.stringify([
        {
          id: 'a',
          cell: '건강/피트니스',
          title: '건강',
          date: '2026-12-17',
          headline: '건강 헤드라인',
          text: '둘째 문장이다.',
          videoId: '건강/피트니스2',
          t: 0,
          day: TODAY,
        },
        {
          id: 'b',
          cell: '기술/개발',
          title: '기술·개발',
          date: '2026-12-01',
          headline: '옛 헤드라인',
          text: '옛 문장이다.',
          videoId: 'old1',
          t: 75,
          day: '2026-12-01',
        },
      ])
    );
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-saved'));
    expect(screen.getByTestId('ed-saved-lines-tab').textContent).toBe('문장 2');
    expect(screen.getAllByTestId('ed-line')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('ed-span-week'));
    expect(screen.getAllByTestId('ed-line')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('ed-span-all'));
    fireEvent.click(screen.getByTestId('ed-lines-copy'));
    expect(clip.mock.calls[0]![0]).toBe(
      '[12.17 목 · 건강] 건강 헤드라인\n- 둘째 문장이다. (https://youtu.be/건강/피트니스2)\n\n' +
        '[12.01 화 · 기술·개발] 옛 헤드라인\n- 옛 문장이다. (https://youtu.be/old1?t=75)'
    );
    await waitFor(() =>
      expect(screen.getByTestId('ed-toast').textContent).toBe('문장 2개를 복사했어요')
    );
    // today's sentence opens its field at the sentence
    fireEvent.click(within(screen.getAllByTestId('ed-line')[0]!).getByText('둘째 문장이다.'));
    expect(screen.getByTestId('ed-tab-cover').hidden).toBe(false);
    await waitFor(() =>
      expect(coverOf('건강/피트니스').querySelector('.ed-sent[data-on]')!.textContent).toContain(
        '둘째 문장이다.'
      )
    );
    // and one is let go from the list
    fireEvent.click(screen.getByTestId('ed-nav-saved'));
    fireEvent.click(within(screen.getAllByTestId('ed-line')[1]!).getByLabelText('문장 저장 취소'));
    expect(screen.getAllByTestId('ed-line')).toHaveLength(1);
  });
});

describe('another persona, from where the reader is', () => {
  const pick = vi.fn();
  const view = (over: Partial<BriefPersonaView> = {}): BriefPersonaView => ({
    value: 'general',
    options: BRIEF_PERSONA_COPY.options,
    busy: false,
    onPick: pick,
    ...over,
  });
  beforeEach(() => pick.mockClear());

  it('the top says who is read as and opens the people; the others are offered again after a text', async () => {
    mount({ persona: view() });
    const page = await waitFor(() => coverOf('건강/피트니스'));
    const who = screen.getByTestId('ed-who');
    expect(who.textContent).toBe('일반');
    fireEvent.click(who);
    const sheet = screen.getByTestId('ed-sheet');
    expect(within(sheet).getByTestId('ed-sheet-general').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(sheet).getByTestId('ed-sheet-company'));
    expect(pick).toHaveBeenLastCalledWith('company');
    // after the text: the others only
    const others = within(page).getByTestId('ed-others');
    expect([...others.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '창업가',
      '직장인',
    ]);
    fireEvent.click(within(others).getByTestId('ed-other-independent'));
    expect(pick).toHaveBeenLastCalledWith('independent');
  });

  it('the people are a sheet: the way back puts it away', async () => {
    mount({ persona: view({ value: 'company' }) });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.getByTestId('ed-who').textContent).toBe('직장인');
    fireEvent.click(screen.getByTestId('ed-who'));
    expect(
      within(screen.getByTestId('ed-sheet'))
        .getByTestId('ed-sheet-company')
        .getAttribute('aria-pressed')
    ).toBe('true');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(sheetIsOpen()).toBe(false));
  });

  it('while a change is on its way the pages do not take a touch', async () => {
    mount({ persona: view({ busy: true }) });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.getByTestId('ed-pager').hasAttribute('data-busy')).toBe(true);
    expect((screen.getByTestId('ed-who') as HTMLButtonElement).disabled).toBe(true);
  });

  it('after the last field the next persona follows, from its first field', async () => {
    const where = vi.fn();
    mount({ persona: view(), app: { startCell: '건강/피트니스', onWhere: where } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    const card = within(coverOf('건강/피트니스')).getByTestId('ed-next-card');
    expect(card.textContent).toContain('창업가에게 맞춘 글 보기');
    fireEvent.click(card);
    expect(pick).toHaveBeenCalledWith('independent');
    expect(where).toHaveBeenLastCalledWith({ cell: '기술/개발', tab: 'cover' });
    expect(screen.queryByTestId('ed-end')).toBeNull();
  });

  it('after the last field of the last persona the day ends', async () => {
    mount({ persona: view({ value: 'company' }), app: { startCell: '건강/피트니스' } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    const card = within(coverOf('건강/피트니스')).getByTestId('ed-next-card');
    expect(card.textContent).toContain('오늘의 마지막 분야입니다');
    fireEvent.click(card);
    await waitFor(() => screen.getByTestId('ed-end'));
    expect(pick).not.toHaveBeenCalled();
  });

  it('the index chooses a persona too, and tells where the reader is so a change comes back to it', async () => {
    const where = vi.fn();
    mount({ persona: view(), app: { onWhere: where } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-index'));
    expect(where).toHaveBeenLastCalledWith({ cell: '기술/개발', tab: 'index' });
    fireEvent.click(screen.getByTestId('ed-index-who'));
    fireEvent.click(within(screen.getByTestId('ed-sheet')).getByTestId('ed-sheet-company'));
    expect(pick).toHaveBeenCalledWith('company');
  });

  it('opens on the screen it is asked for', async () => {
    mount({ persona: view(), app: { startTab: 'index' } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.getByTestId('ed-tab-cover').hidden).toBe(true);
    expect(screen.getByTestId('ed-nav-index').getAttribute('aria-current')).toBe('page');
  });

  it('a field read under one persona is not read when the other persona has another brief there', async () => {
    window.localStorage.setItem(
      READ_RECORD_KEY,
      JSON.stringify({
        keys: ['기술/개발|2026-12-17', '건강/피트니스|2026-12-17'],
        days: {},
        heads: {
          '기술/개발|2026-12-17': '기술헤드라인',
          '건강/피트니스|2026-12-17': '다른헤드라인',
        },
      })
    );
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-index'));
    const rows = [...screen.getByTestId('ed-index').querySelectorAll('.ed-item')] as HTMLElement[];
    expect(rows.map((r) => r.dataset.s)).toEqual(['read', 'now', 'none']);
  });
});

describe('index, saved and profile', () => {
  it('the index lists every field, marks what was read and shows the field itself', async () => {
    window.localStorage.setItem(
      READ_RECORD_KEY,
      JSON.stringify({ keys: ['기술/개발|2026-12-17'], days: {} })
    );
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-index'));
    const rows = [...screen.getByTestId('ed-index').querySelectorAll('.ed-item')] as HTMLElement[];
    expect(rows.map((r) => r.dataset.s)).toEqual(['read', 'now', 'none']);
    expect((rows[2] as HTMLButtonElement).disabled).toBe(true);
    expect(rows[2]!.textContent).toContain('아직 브리프가 없습니다');
    expect(screen.getByText('1 / 2 읽음')).toBeTruthy();
    fireEvent.click(rows[0]!);
    // today is shown again, on that field
    expect(screen.getByTestId('ed-tab-cover').hidden).toBe(false);
    const moves = kinds('field_switch').map((c) => c[1] as { to: string; value: string });
    expect(moves[moves.length - 1]).toMatchObject({ to: '기술/개발', value: 'index' });
    expect(screen.getByTestId('ed-ftab-0').getAttribute('aria-selected')).toBe('true');
  });

  it('the saved list shows the saved headlines and takes one off', async () => {
    api.fetchHeadlineSaves.mockResolvedValue([{ cell: '기술/개발', seen_date: '2026-12-17' }]);
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-saved'));
    fireEvent.click(screen.getByTestId('ed-saved-heads-tab'));
    const list = screen.getByTestId('ed-saved');
    await waitFor(() => expect(list.textContent).toContain('기술 헤드라인'));
    fireEvent.click(within(list).getByLabelText('저장 취소'));
    expect(api.postHeadlineSave).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      on: false,
    });
    expect(within(list).getByLabelText('헤드라인 저장')).toBeTruthy();
  });

  it("the reader's own things are a sheet from the menu: the account, the record kept on the device, the way out", async () => {
    window.localStorage.setItem(
      READ_RECORD_KEY,
      JSON.stringify({
        keys: ['기술/개발|2026-12-17', '건강/피트니스|2026-12-17'],
        days: { [TODAY]: { cells: ['기술/개발', '건강/피트니스'], of: 2 } },
      })
    );
    const { logout } = mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.queryByTestId('ed-me-sheet')).toBeNull();
    fireEvent.click(screen.getByTestId('ed-nav-me'));
    const sheet = screen.getByTestId('ed-me-sheet');
    expect(sheet.textContent).toContain('참여자');
    expect(sheet.textContent).toContain('p@example.com');
    expect(sheet.textContent).toContain('1일 모두 읽음');
    expect(sheet.textContent).toContain('이 기기에만 남습니다');
    expect(sheet.querySelector('.ed-stats')!.textContent).toContain('2 편');
    fireEvent.click(within(sheet).getByText('로그아웃'));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

describe('a persona of the reader, made by the reader', () => {
  const view = (own: Array<{ value: string; label: string }>, max = 3) => {
    const onAdd = vi.fn();
    const onRemove = vi.fn();
    const onPick = vi.fn();
    const persona: BriefPersonaView = {
      value: 'general',
      options: [...BRIEF_PERSONA_COPY.options, ...own.map((o) => ({ ...o, description: '' }))],
      busy: false,
      onPick,
      custom: {
        canAdd: own.length < max,
        max,
        left: max - own.length,
        labelMax: 20,
        cells: ['기술·개발', '비즈니스', '학습'],
        sources: BRIEF_PERSONA_COPY.options,
        own,
        onAdd,
        onRemove,
      },
    };
    return { persona, onAdd, onRemove, onPick };
  };
  /** The people to choose from, opened from the top of today. */
  const openPeople = async (): Promise<HTMLElement> => {
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-who'));
    return screen.getByTestId('ed-sheet');
  };

  it('lists the personas the server gives and picks one', async () => {
    const v = view([{ value: 'u-1', label: '내 조합' }]);
    mount({ persona: v.persona });
    const me = await openPeople();
    const rows = [
      ...within(me).getByTestId('ed-personas').querySelectorAll('.ed-people-one:not([data-add])'),
    ];
    expect(rows.map((r) => r.querySelector('strong')!.textContent)).toEqual([
      '일반',
      '창업가',
      '직장인',
      '내 조합',
    ]);
    expect(rows[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(rows[3]!.textContent).toContain('직접 만든 사람');
    fireEvent.click(rows[3]!);
    expect(v.onPick).toHaveBeenCalledWith('u-1');
  });

  it('makes one on its own screen: a name is needed, only the changed fields are sent', async () => {
    const v = view([]);
    mount({ persona: v.persona });
    const me = await openPeople();
    expect(within(me).getByTestId('ed-persona-add').textContent).toContain(
      '3명 더 만들 수 있습니다'
    );
    fireEvent.click(within(me).getByTestId('ed-persona-add'));
    const form = await waitFor(() => screen.getByTestId('ed-persona-form'));
    const save = screen.getByTestId('ed-persona-save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByTestId('ed-persona-count').textContent).toBe('아직 바꾼 분야가 없습니다');
    // every field starts on 일반
    expect(
      [...form.querySelectorAll('.ed-pf-field')].map(
        (f) => f.querySelector('button[aria-pressed="true"]')!.textContent
      )
    ).toEqual(['일반', '일반', '일반']);
    fireEvent.click(screen.getByTestId('ed-persona-비즈니스-independent'));
    fireEvent.click(screen.getByTestId('ed-persona-학습-company'));
    fireEvent.click(screen.getByTestId('ed-persona-학습-general')); // changed back
    expect(screen.getByTestId('ed-persona-count').textContent).toBe('1개 분야를 바꿨습니다');
    fireEvent.click(save);
    expect(v.onAdd).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('ed-persona-name'), { target: { value: '  창업 준비 ' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(v.onAdd).toHaveBeenCalledWith('창업 준비', { 비즈니스: 'independent' });
  });

  it('the done key of the keyboard makes it too', async () => {
    const v = view([]);
    mount({ persona: v.persona });
    const me = await openPeople();
    fireEvent.click(within(me).getByTestId('ed-persona-add'));
    const form = await waitFor(() => screen.getByTestId('ed-persona-form'));
    fireEvent.change(screen.getByTestId('ed-persona-name'), { target: { value: '내 것' } });
    fireEvent.submit(form);
    expect(v.onAdd).toHaveBeenCalledWith('내 것', {});
  });

  it('removing asks once, and cancel is the button where the first touch was', async () => {
    const v = view([{ value: 'u-1', label: '내 조합' }]);
    mount({ persona: v.persona });
    const me = await openPeople();
    // the reader's own people are removed only after 편집 is touched
    expect(within(me).queryByTestId('ed-persona-remove')).toBeNull();
    fireEvent.click(within(me).getByTestId('ed-people-edit'));
    fireEvent.click(within(me).getByTestId('ed-persona-remove'));
    expect(v.onRemove).not.toHaveBeenCalled();
    const ask = me.querySelector('.ed-people-ask[role=group]')!;
    // the last button of the row (where the finger is) cancels
    expect([...ask.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['삭제', '취소']);
    fireEvent.click(within(me).getByTestId('ed-persona-remove-no'));
    expect(me.querySelector('.ed-people-ask[role=group]')).toBeNull();
    expect(v.onRemove).not.toHaveBeenCalled();
    fireEvent.click(within(me).getByTestId('ed-persona-remove'));
    fireEvent.click(within(me).getByTestId('ed-persona-remove-yes'));
    expect(v.onRemove).toHaveBeenCalledWith('u-1');
  });

  it('says so when the server could not store or remove it', async () => {
    const v = view([{ value: 'u-1', label: '내 조합' }]);
    v.onAdd.mockResolvedValue('failed');
    v.onRemove.mockResolvedValue('gone');
    mount({ persona: v.persona });
    const me = await openPeople();
    fireEvent.click(within(me).getByTestId('ed-people-edit'));
    fireEvent.click(within(me).getByTestId('ed-persona-remove'));
    fireEvent.click(within(me).getByTestId('ed-persona-remove-yes'));
    await waitFor(() =>
      expect(within(me).getByTestId('ed-persona-said').textContent).toBe('이미 지워졌습니다.')
    );
    fireEvent.click(within(me).getByTestId('ed-persona-add'));
    await waitFor(() => screen.getByTestId('ed-persona-form'));
    fireEvent.change(screen.getByTestId('ed-persona-name'), { target: { value: '내 것' } });
    fireEvent.click(screen.getByTestId('ed-persona-save'));
    const bar = screen.getByTestId('ed-bar-persona');
    await waitFor(() =>
      expect(within(bar).getByTestId('ed-persona-said').textContent).toContain('만들지 못했습니다')
    );
    // the form and what was typed stay for another try
    expect((screen.getByTestId('ed-persona-name') as HTMLInputElement).value).toBe('내 것');
  });

  it('at the limit says how many there can be instead of the add row', async () => {
    const v = view(
      [
        { value: 'u-1', label: '하나' },
        { value: 'u-2', label: '둘' },
      ],
      2
    );
    mount({ persona: v.persona });
    const me = await openPeople();
    expect(within(me).queryByTestId('ed-persona-add')).toBeNull();
    expect(within(me).getByTestId('ed-persona-full').textContent).toContain(
      '직접 만든 사람은 2명까지 둘 수 있습니다'
    );
  });

  it('without the setting from the server nothing about personas is drawn', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.queryByTestId('ed-who')).toBeNull();
    expect(screen.queryByTestId('ed-personas')).toBeNull();
    expect(screen.queryByTestId('ed-others')).toBeNull();
  });
});

describe('the personas arrive after the pages', () => {
  it('their row keeps its room while they are asked for, and none is kept when there are none', async () => {
    const { rerender, unmount } = mount({ app: { personaWait: true } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.getByTestId('ed-views-wait')).toBeTruthy();
    void rerender;
    unmount();
    mount({ app: { personaWait: false } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.queryByTestId('ed-views-wait')).toBeNull();
  });
});

describe('personas are drawn as people', () => {
  const pick = vi.fn();
  const people: BriefPersonaView = {
    value: 'general',
    options: [
      ...BRIEF_PERSONA_COPY.options,
      { value: 'agentic', label: 'AI 개발자', description: '에이전트 개발 · 연구' },
    ],
    busy: false,
    onPick: pick,
  };
  beforeEach(() => pick.mockClear());

  it('each has a face of its own: the one read as at the top, all of them large to choose from', async () => {
    mount({ persona: people });
    await waitFor(() => expect(covers()).toHaveLength(2));
    const who = screen.getByTestId('ed-who');
    expect(who.querySelector('[data-testid=ed-face]')!.getAttribute('data-face')).toBe('general');
    fireEvent.click(who);
    const all = [...screen.getByTestId('ed-sheet').querySelectorAll('.ed-people-one')];
    expect(all.map((b) => b.querySelector('strong')!.textContent)).toEqual([
      '일반',
      '창업가',
      '직장인',
      'AI 개발자',
    ]);
    // four people, four faces: none is drawn like another
    expect(
      all.map((b) => b.querySelector('[data-testid=ed-face]')!.getAttribute('data-face'))
    ).toEqual(['general', 'independent', 'company', 'agentic']);
  });

  it('after the last field the next person is drawn as a person, not as one more field', async () => {
    mount({ persona: people, app: { startCell: '건강/피트니스' } });
    await waitFor(() => expect(covers()).toHaveLength(2));
    const card = within(coverOf('건강/피트니스')).getByTestId('ed-next-card');
    expect(card.className).toBe('ed-next-person');
    expect(card.textContent).toContain('창업가에게 맞춘 글 보기');
    expect(within(card).getByTestId('ed-face').getAttribute('data-face')).toBe('independent');
    // a field that is followed by a field keeps the field's block
    expect(within(coverOf('기술/개발')).getByTestId('ed-next-card').className).toBe('ed-next');
  });

  it('while the briefs of the person chosen are read, that person is shown over the pages', async () => {
    const view = mount({ persona: people });
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(within(coverOf('기술/개발')).getByTestId('ed-other-company'));
    expect(pick).toHaveBeenCalledWith('company');
    view.rerender(
      <EditionApp
        cells={CELLS}
        home={{
          current: TECH,
          lastDomain: TECH.domain,
          others: [
            { domain: HEALTH.domain, seen_date: HEALTH.seen_date, headline: HEALTH.headline },
          ],
          today: TODAY,
          cells: CELLS,
          experiment: false,
        }}
        today={TODAY}
        account={{ name: '참여자', email: 'p@example.com', onLogout: () => undefined }}
        cache={createBriefCache(() => Promise.resolve(TECH))}
        persona={{ ...people, busy: true }}
      />
    );
    const arriving = screen.getByTestId('ed-arrive');
    expect(arriving.textContent).toContain('직장인');
    expect(within(arriving).getByTestId('ed-face').getAttribute('data-face')).toBe('company');
  });

  it("the app's own logo stands at the top", async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(within(screen.getByTestId('ed-topbar')).getByTestId('brand-logo')).toBeTruthy();
  });
});

describe('the menu and the edge of the text', () => {
  it('the menu is pictures with a name for a screen reader, and the reading screen marks its lower edge', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    const nav = screen.getByLabelText('메뉴');
    const buttons = [...nav.querySelectorAll('button')];
    expect(buttons.map((b) => b.querySelector('.ed-sr')!.textContent)).toEqual([
      '오늘',
      '목차',
      '저장',
      '나',
    ]);
    expect(buttons.every((b) => b.querySelector('svg')!.getAttribute('width') === '26')).toBe(true);
    // the soft edge over the bars belongs to the reading screen only
    expect(screen.getByTestId('ed-chrome').hasAttribute('data-today')).toBe(true);
    fireEvent.click(screen.getByTestId('ed-nav-saved'));
    expect(screen.getByTestId('ed-chrome').hasAttribute('data-today')).toBe(false);
  });
});

describe('one way to the people, wherever the reader is', () => {
  it('today and the index name who is read as with the same face and open the same people', async () => {
    const pick = vi.fn();
    mount({
      persona: {
        value: 'company',
        options: BRIEF_PERSONA_COPY.options,
        busy: false,
        onPick: pick,
      },
    });
    await waitFor(() => expect(covers()).toHaveLength(2));
    const ways: Array<() => HTMLElement> = [
      () => screen.getByTestId('ed-who'),
      () => {
        fireEvent.click(screen.getByTestId('ed-nav-index'));
        return screen.getByTestId('ed-index-who');
      },
    ];
    for (const way of ways) {
      const entry = way();
      expect(entry.textContent).toBe('직장인');
      expect(entry.querySelector('[data-testid=ed-face]')!.getAttribute('data-face')).toBe(
        'company'
      );
      fireEvent.click(entry);
      const sheet = screen.getByTestId('ed-sheet');
      expect(
        [...sheet.querySelectorAll('.ed-people-one strong')].map((x) => x.textContent)
      ).toEqual(['일반', '창업가', '직장인']);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(sheetIsOpen()).toBe(false));
    }
    // no other list of personas is anywhere
    expect(screen.getByTestId('ed-root').querySelector('.ed-opt')).toBeNull();
  });
});

describe("a persona's own names for the fields", () => {
  it('the row of fields and the index show the names the persona gives, in the same places', async () => {
    mount({
      persona: {
        value: 'agentic',
        options: [
          ...BRIEF_PERSONA_COPY.options,
          {
            value: 'agentic',
            label: 'AI 개발자',
            description: '에이전트 개발 · 연구',
            cells: { '기술/개발': '아키텍처 · 오케스트레이션' },
          },
        ],
        busy: false,
        onPick: vi.fn(),
      },
    });
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(
      [...screen.getByTestId('ed-ftabs').querySelectorAll('button')].map((t) => t.textContent)
    ).toEqual(['아키텍처 · 오케스트레이션', '건강']);
    // the place is the same: what is stored and read is the goal cell
    expect(covers().map((c) => c.dataset.cell)).toEqual(['기술/개발', '건강/피트니스']);
  });
});
