import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MorningHomePages, MorningPage } from '@/features/morning-cards/api';

/*
 * The edition app (WO-2026-12-18-edition-app): what a reader sees and what is recorded, on stored
 * briefs. The YouTube player is replaced: it needs a browser.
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

import { EditionApp } from '@/features/edition/EditionApp';
import { READ_RECORD_KEY } from '@/features/edition/use-read-record';
import { createBriefCache } from '@/features/morning-feed/brief-cache';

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

function mount(over: { read?: (cell: string, date: string) => Promise<MorningPage | null> } = {}) {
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
    />
  );
  return { ...view, logout };
}

const covers = (): HTMLElement[] => screen.getAllByTestId('ed-cover');
const coverOf = (cell: string): HTMLElement => covers().find((c) => c.dataset.cell === cell)!;
const kinds = (name: string): unknown[][] => api.record.mock.calls.filter((c) => c[0] === name);

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/morning-cards?view=watch');
  Object.values(api).forEach((f) => f.mockClear());
  api.fetchHeadlineSaves.mockResolvedValue([]);
  api.shareToKakao.mockResolvedValue(true);
});
afterEach(() => cleanup());

describe('cover', () => {
  it('draws one cover per field with a brief and none for a field without', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(covers().map((c) => c.dataset.cell)).toEqual(['기술/개발', '건강/피트니스']);
    expect(within(coverOf('기술/개발')).getByTestId('ed-headline')!.textContent).toContain(
      '기술 헤드라인'
    );
  });

  it('shows the videos length against the reading time when every video has a length', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    expect(cover.querySelector('.ed-condense-from')!.textContent).toContain('영상 2편');
    expect(cover.querySelector('.ed-condense-from')!.textContent).toContain('30분');
    expect(cover.querySelector('.ed-condense-to')!.textContent).toContain('1분');
    // the cited second sits on its bar: 300 of 600 s, on a bar half as long as the longest
    const tick = cover.querySelector('.ed-row-bar u') as HTMLElement;
    expect(tick.style.left).toBe('25%');
    expect(cover.querySelector('.ed-stamp')!.textContent).toContain('3 / 3');
  });

  it('writes the number of videos, and no made-up minutes, when a length is missing', async () => {
    mount();
    const cover = await waitFor(() => {
      const c = coverOf('건강/피트니스');
      expect(c.querySelector('.ed-condense-to')).not.toBeNull();
      return c;
    });
    await waitFor(() =>
      expect(cover.querySelector('.ed-condense-from span')!.textContent).toContain('2편')
    );
    expect(cover.querySelector('.ed-condense-from')!.textContent).not.toContain('분');
    expect(cover.querySelectorAll('.ed-row-bar u')).toHaveLength(0);
    expect(cover.querySelector('.ed-row-bar em')!.textContent).toContain('인용 2문장');
  });

  it('holds no picture', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(screen.getByTestId('ed-tab-cover').querySelectorAll('img')).toHaveLength(0);
  });

  it('draws nothing until the first cover has its brief', async () => {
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

  it('records the home opening and the cover shown', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(api.postUsageEvent).toHaveBeenCalledWith({ kind: 'home_open' });
    expect(kinds('headline_view')[0]![1]).toEqual({ cell: '기술/개발', seenDate: '2026-12-17' });
  });

  it('saves and unsaves a headline, and puts it back when the server refuses', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    const mark = within(cover).getByTestId('ed-save');
    fireEvent.click(mark);
    expect(mark.getAttribute('aria-pressed')).toBe('true');
    expect(api.postHeadlineSave).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      on: true,
    });
    expect(kinds('headline_save')[0]![1]).toMatchObject({ value: 'on' });
    api.postHeadlineSave.mockRejectedValueOnce(new Error('no'));
    fireEvent.click(within(coverOf('기술/개발')).getByTestId('ed-save'));
    await waitFor(() =>
      expect(
        within(coverOf('기술/개발')).getByTestId('ed-save')!.getAttribute('aria-pressed')
      ).toBe('true')
    );
  });

  it('sends the brief to KakaoTalk with its own address', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    fireEvent.click(within(cover).getByTestId('ed-share'));
    await waitFor(() => expect(kinds('share')).toHaveLength(1));
    const sent = api.shareToKakao.mock.calls[0]![0] as { url: string; headline: string };
    expect(sent.headline).toBe('기술 헤드라인');
    expect(sent.url).toContain('cell=' + encodeURIComponent('기술/개발'));
    expect(sent.url).toContain('date=2026-12-17');
    expect(kinds('share')[0]![1]).toMatchObject({ value: 'kakao' });
  });
});

describe('article', () => {
  const openFirst = async (): Promise<HTMLElement> => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    fireEvent.click(within(cover).getByTestId('ed-read'));
    return waitFor(() => screen.getByTestId('ed-article'));
  };

  it('opens with the brief, records the opening and puts a source chip after each sentence', async () => {
    const art = await openFirst();
    expect(api.postUsageEvent).toHaveBeenCalledWith({
      kind: 'brief_open',
      cell: '기술/개발',
      date: '2026-12-17',
    });
    expect(kinds('headline_select')[0]![1]).toMatchObject({ value: 'button' });
    const chips = [...art.querySelectorAll('.ed-cite')].map((c) => c.textContent);
    // a second in the video is written; a source without one is the video's number alone
    expect(chips).toEqual(['1 ▸ 5:00', '2', '1 ▸ 5:40']);
    expect(within(art).getByText('덧붙임')).toBeTruthy();
    expect(within(art).getByTestId('ed-ledger')!.textContent).toContain(
      '문장 3개에 모두 영상 출처'
    );
  });

  it('a chip docks the player at that second and marks the sentence', async () => {
    const art = await openFirst();
    expect(screen.queryByTestId('ed-dock')).toBeNull();
    fireEvent.click(art.querySelectorAll('.ed-cite')[0]!);
    const player = await waitFor(() => screen.getByTestId('player'));
    expect(player.getAttribute('data-video')).toBe('기술/개발1');
    expect(player.getAttribute('data-t')).toBe('300');
    expect(art.querySelector('.ed-sent[data-on]')!.textContent).toContain('첫 문장이다.');
    expect(screen.getByTestId('ed-dock-at')!.textContent).toContain('1 ▸ 5:00 / 10:00');
    expect(kinds('sentence_tap')[0]![1]).toMatchObject({
      cell: '기술/개발',
      videoId: '기술/개발1',
      value: 'body',
    });
  });

  it('the video view uses the same player and lists the parts the brief uses', async () => {
    const art = await openFirst();
    fireEvent.click(art.querySelectorAll('.ed-cite')[0]!);
    await waitFor(() => screen.getByTestId('player'));
    fireEvent.click(screen.getByTestId('ed-dock-mode'));
    const video = await waitFor(() => screen.getByTestId('ed-video'));
    expect(screen.getAllByTestId('player')).toHaveLength(1);
    const parts = [...video.querySelectorAll('.ed-part')];
    expect(parts.map((x) => x.querySelector('b')!.textContent)).toEqual(['5:00', '5:40']);
    expect(kinds('video_full')[0]![1]).toMatchObject({ videoId: '기술/개발1', value: 'dock' });
    fireEvent.click(parts[1]!);
    await waitFor(() => expect(screen.getByTestId('player')!.getAttribute('data-t')).toBe('340'));
    fireEvent.click(screen.getByTestId('ed-dock-close'));
    expect(screen.queryByTestId('ed-dock')).toBeNull();
  });

  it('an evidence row on the cover opens the article in the video view at its second', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    fireEvent.click(cover.querySelectorAll('.ed-row')[0]!);
    const player = await waitFor(() => screen.getByTestId('player'));
    expect(player.getAttribute('data-t')).toBe('300');
    expect(screen.getByTestId('ed-video')).toBeTruthy();
    expect(api.postUsageEvent).toHaveBeenCalledWith({
      kind: 'evidence_open',
      cell: '기술/개발',
      date: '2026-12-17',
      video_id: '기술/개발1',
      value: 'home',
    });
  });

  it('a reaction is stored once per choice', async () => {
    const art = await openFirst();
    fireEvent.click(within(art).getByText('도움이 됐어요'));
    fireEvent.click(within(art).getByText('도움이 됐어요'));
    expect(api.postBriefFeedback).toHaveBeenCalledTimes(1);
    expect(api.postBriefFeedback).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      value: 'useful',
    });
    expect(kinds('reaction')[0]![1]).toMatchObject({ value: 'useful' });
  });

  it('the next brief is the next one not read; after the last, the end shows every field read', async () => {
    const art = await openFirst();
    expect(within(art).getByTestId('ed-next')!.textContent).toContain('건강 헤드라인');
    fireEvent.click(within(art).getByTestId('ed-next'));
    await waitFor(() =>
      expect(screen.getByTestId('ed-article').querySelector('h2')!.textContent).toContain(
        '건강 헤드라인'
      )
    );
    const rec = JSON.parse(window.localStorage.getItem(READ_RECORD_KEY)!) as { keys: string[] };
    expect(rec.keys).toEqual(['기술/개발|2026-12-17']);
    fireEvent.click(within(screen.getByTestId('ed-article')).getByTestId('ed-next'));
    const end = await waitFor(() => screen.getByTestId('ed-end'));
    expect(end.querySelector('.ed-end-big b')!.textContent).toContain('2/2');
    expect(end.textContent).toContain('오늘 판을 다 읽었습니다');
    // the lengths together are written only when every brief has them: 건강 has none
    expect(end.querySelector('.ed-end-sum')!.textContent).toContain('영상 4편');
    expect(end.querySelector('.ed-end-sum div')!.textContent).not.toContain('분');
  });

  it('the browser back closes the article', async () => {
    await openFirst();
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
    const cover = await waitFor(() => coverOf('건강/피트니스'));
    fireEvent.click(within(cover).getByTestId('ed-read'));
    await waitFor(() =>
      expect(screen.getByTestId('ed-article')!.textContent).toContain(
        '브리프를 불러오지 못했습니다'
      )
    );
  });
});

describe('index, saved and profile', () => {
  it('the index lists every field, marks what was read and opens a cover', async () => {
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
    expect(screen.getByText('1 / 2 읽음 →')).toBeTruthy();
    fireEvent.click(rows[0]!);
    expect(screen.getByTestId('ed-tab-cover')!.hasAttribute('hidden')).toBe(false);
    expect(kinds('field_switch')[0]![1]).toMatchObject({
      from: '건강/피트니스',
      to: '기술/개발',
      value: 'index',
    });
  });

  it('the saved list shows the saved headlines and takes one off', async () => {
    api.fetchHeadlineSaves.mockResolvedValue([{ cell: '기술/개발', seen_date: '2026-12-17' }]);
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-saved'));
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

  it('the profile shows the account, the record kept on the device and logs out', async () => {
    window.localStorage.setItem(
      READ_RECORD_KEY,
      JSON.stringify({
        keys: ['기술/개발|2026-12-17', '건강/피트니스|2026-12-17'],
        days: { [TODAY]: { cells: ['기술/개발', '건강/피트니스'], of: 2 } },
      })
    );
    const { logout } = mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-me'));
    const me = screen.getByTestId('ed-me');
    expect(me.textContent).toContain('참여자');
    expect(me.textContent).toContain('p@example.com');
    expect(me.textContent).toContain('1일 완독');
    expect(me.querySelector('.ed-stats')!.textContent).toContain('2 편');
    fireEvent.click(within(me).getByText('로그아웃'));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
