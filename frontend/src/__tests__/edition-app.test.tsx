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

import { EditionApp } from '@/features/edition/EditionApp';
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
    />
  );
  return { ...view, logout };
}

const covers = (): HTMLElement[] => screen.getAllByTestId('ed-cover');
const coverOf = (cell: string): HTMLElement => covers().find((c) => c.dataset.cell === cell)!;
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

describe('cover', () => {
  it('draws one cover per field with a brief and none for a field without', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(covers().map((c) => c.dataset.cell)).toEqual(['기술/개발', '건강/피트니스']);
    expect(within(coverOf('기술/개발')).getByTestId('ed-headline').textContent).toContain(
      '기술 헤드라인'
    );
  });

  it('the headline comes before everything else of the brief, and there is no picture', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    const inner = cover.querySelector('.ed-page-in')!;
    const order = [...inner.children].map((c) => c.className.split(' ')[0]);
    expect(order).toEqual(['ed-kicker', 'ed-headline', 'ed-facts', 'ed-cta']);
    expect(screen.getByTestId('ed-tab-cover').querySelectorAll('img')).toHaveLength(0);
  });

  it('says what the brief was made from: the videos, their length when every one has it, the reading time', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    const facts = within(cover).getByTestId('ed-facts');
    expect(facts.textContent).toContain('영상 2편 · 30분을 1분에 읽습니다.');
    expect(facts.textContent).toContain('문장 3개 모두 영상 출처가 있습니다');
  });

  it('writes no made-up minutes when a video has no stored length', async () => {
    mount();
    const facts = await waitFor(() => within(coverOf('건강/피트니스')).getByTestId('ed-facts'));
    expect(facts.querySelector('b')!.textContent).toBe('영상 2편');
    expect(facts.textContent).toContain('영상 2편을 1분에 읽습니다.');
  });

  it('a brief of another day says when it came out', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    expect(cover.querySelector('.ed-kicker')!.textContent).toContain('12.17 목 발행');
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

  it('names the next field under the cover and goes to it', async () => {
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    const next = screen.getByTestId('ed-turn-next');
    expect(next.textContent).toContain('건강');
    fireEvent.click(next);
    expect(kinds('field_switch')[0]![1]).toMatchObject({
      from: '기술/개발',
      to: '건강/피트니스',
      value: 'turn',
    });
    // at the last field there is no next
    expect((screen.getByTestId('ed-turn-next') as HTMLButtonElement).disabled).toBe(true);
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
      expect(within(coverOf('기술/개발')).getByTestId('ed-save').getAttribute('aria-pressed')).toBe(
        'true'
      )
    );
  });

  it('sends the brief to KakaoTalk with its own address', async () => {
    mount();
    const cover = await waitFor(() => coverOf('기술/개발'));
    fireEvent.click(within(cover).getByTestId('ed-share'));
    await waitFor(() => expect(kinds('share')).toHaveLength(1));
    const sent = (
      api.shareToKakao.mock.calls[0] as unknown as [{ url: string; headline: string }]
    )[0];
    expect(sent.headline).toBe('기술 헤드라인');
    expect(sent.url).toContain('cell=' + encodeURIComponent('기술/개발'));
    expect(sent.url).toContain('date=2026-12-17');
    expect(kinds('share')[0]![1]).toMatchObject({ value: 'kakao' });
  });

  it('a brief left part-way says so on its button, a read one too', async () => {
    keepPlace('기술/개발|2026-12-17', 400);
    window.localStorage.setItem(
      READ_RECORD_KEY,
      JSON.stringify({ keys: ['건강/피트니스|2026-12-17'], days: {} })
    );
    mount();
    await waitFor(() => expect(covers()).toHaveLength(2));
    expect(within(coverOf('기술/개발')).getByTestId('ed-read').textContent).toBe('이어 읽기');
    expect(within(coverOf('건강/피트니스')).getByTestId('ed-read').textContent).toBe('다시 읽기');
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
    const cover = await waitFor(() => coverOf('기술/개발'));
    fireEvent.click(within(cover).getByTestId('ed-read'));
    return waitFor(() => screen.getByTestId('ed-article'));
  };

  it('opens with the text, records the opening and marks each source with its video number only', async () => {
    const art = await openFirst();
    expect(api.postUsageEvent).toHaveBeenCalledWith({
      kind: 'brief_open',
      cell: '기술/개발',
      date: '2026-12-17',
    });
    expect(kinds('headline_select')[0]![1]).toMatchObject({ value: 'button' });
    // the number of the video, no time in the text
    expect([...art.querySelectorAll('.ed-ref')].map((c) => c.textContent)).toEqual(['1', '2', '1']);
    expect(art.querySelector('.ed-art-kicker')!.textContent).toContain('읽기 1분');
    expect(within(art).getByTestId('ed-art-hint').textContent).toContain(
      '영상 2편에서 나온 글입니다'
    );
    expect(within(art).getByText('덧붙임')).toBeTruthy();
    const sources = within(art).getByTestId('ed-sources');
    expect(sources.textContent).toContain('근거 영상 2편');
    expect(sources.textContent).toContain('문장 3개 모두 영상 출처가 있습니다');
    // the text comes before the reaction, the next brief and the sources
    const kids = [...art.querySelector('.ed-art-body')!.children].map(
      (c) => c.getAttribute('data-testid') ?? c.className.split(' ')[0]
    );
    expect(kids.slice(-3)).toEqual(['ed-react', 'ed-next-card', 'ed-sources']);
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
    fireEvent.click(screen.getByTestId('ed-dock-close'));
    expect(screen.queryByTestId('ed-dock')).toBeNull();
    expect(art.querySelector('.ed-sent[data-on]')).toBeNull();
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

  it('back, save, share and the next brief are in the bar under the text', async () => {
    await openFirst();
    const bar = screen.getByTestId('ed-bar');
    expect([...bar.querySelectorAll('button')].map((b) => b.getAttribute('data-testid'))).toEqual([
      'ed-back',
      'ed-art-save',
      'ed-art-share',
      'ed-next',
    ]);
    fireEvent.click(within(bar).getByTestId('ed-art-save'));
    expect(api.postHeadlineSave).toHaveBeenCalledWith({
      cell: '기술/개발',
      date: '2026-12-17',
      on: true,
    });
    expect(within(bar).getByTestId('ed-art-save').getAttribute('aria-pressed')).toBe('true');
    // the cover under it shows the same
    expect(within(coverOf('기술/개발')).getByTestId('ed-save').getAttribute('aria-pressed')).toBe(
      'true'
    );
    fireEvent.click(within(bar).getByTestId('ed-art-share'));
    await waitFor(() => expect(api.shareToKakao).toHaveBeenCalledTimes(1));
  });

  it('the next brief is the next one not read; after the last, the end shows every field read', async () => {
    await openFirst();
    expect(screen.getByTestId('ed-next').textContent).toContain('건강');
    expect(screen.getByTestId('ed-next-card').textContent).toContain('건강 헤드라인');
    fireEvent.click(screen.getByTestId('ed-next'));
    await waitFor(() =>
      expect(screen.getByTestId('ed-article').querySelector('h2')!.textContent).toContain(
        '건강 헤드라인'
      )
    );
    const rec = JSON.parse(window.localStorage.getItem(READ_RECORD_KEY)!) as { keys: string[] };
    expect(rec.keys).toEqual(['기술/개발|2026-12-17']);
    expect(screen.getByTestId('ed-next').textContent).toContain('오늘 판 끝');
    fireEvent.click(screen.getByTestId('ed-next'));
    const end = await waitFor(() => screen.getByTestId('ed-end'));
    expect(end.querySelector('.ed-end-big b')!.textContent!.replace(/\s/g, '')).toBe('2/2');
    expect(end.textContent).toContain('오늘 판을 다 읽었습니다');
    // the lengths together are written only when every brief has them: 건강 has none
    expect(within(end).getByTestId('ed-end-sum').querySelector('b')!.textContent).toBe('영상 4편');
  });

  it('leaving a brief shows the cover of the first field not read yet', async () => {
    await openFirst();
    fireEvent.click(screen.getByTestId('ed-next')); // 기술 is read, 건강 is open
    await waitFor(() =>
      expect(screen.getByTestId('ed-article').querySelector('h2')!.textContent).toContain('건강')
    );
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
    const moves = kinds('field_switch').map((c) => c[1] as { to: string; value: string });
    expect(moves[moves.length - 1]).toMatchObject({ to: '건강/피트니스', value: 'next' });
  });

  it('a brief that cannot be read says so', async () => {
    mount({
      read: (cell) => (cell === TECH.domain ? Promise.resolve(TECH) : Promise.resolve(null)),
    });
    const cover = await waitFor(() => coverOf('건강/피트니스'));
    fireEvent.click(within(cover).getByTestId('ed-read'));
    await waitFor(() =>
      expect(screen.getByTestId('ed-article').textContent).toContain('브리프를 불러오지 못했습니다')
    );
  });
});

describe('index, saved and profile', () => {
  it('the index lists every field, marks what was read and opens the brief itself', async () => {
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
    await waitFor(() =>
      expect(screen.getByTestId('ed-article').querySelector('h2')!.textContent).toContain(
        '기술 헤드라인'
      )
    );
    const picks = kinds('headline_select').map((c) => c[1] as { value: string });
    expect(picks[picks.length - 1]).toMatchObject({ cell: '기술/개발', value: 'index' });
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
    expect(me.textContent).toContain('1일 모두 읽음');
    expect(me.textContent).toContain('이 기기에서 읽은 것만 셉니다');
    expect(me.querySelector('.ed-stats')!.textContent).toContain('2 편');
    fireEvent.click(within(me).getByText('로그아웃'));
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
  const openProfile = async (): Promise<HTMLElement> => {
    await waitFor(() => expect(covers()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('ed-nav-me'));
    return screen.getByTestId('ed-me');
  };

  it('lists the personas the server gives and picks one', async () => {
    const v = view([{ value: 'u-1', label: '내 조합' }]);
    mount({ persona: v.persona });
    const me = await openProfile();
    const rows = [...within(me).getByTestId('ed-personas').querySelectorAll('.ed-opt')];
    expect(rows.map((r) => r.querySelector('strong')!.textContent)).toEqual([
      '일반',
      '독립해서 일하기',
      '회사에서 일하기',
      '내 조합',
    ]);
    expect(rows[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(rows[3]!.textContent).toContain('내가 만든 맞춤');
    fireEvent.click(rows[3]!);
    expect(v.onPick).toHaveBeenCalledWith('u-1');
  });

  it('makes one on its own screen: a name is needed, only the changed fields are sent', async () => {
    const v = view([]);
    mount({ persona: v.persona });
    const me = await openProfile();
    expect(within(me).getByTestId('ed-persona-add').textContent).toContain(
      '3개 더 만들 수 있습니다'
    );
    fireEvent.click(within(me).getByTestId('ed-persona-add'));
    const form = await waitFor(() => screen.getByTestId('ed-persona-form'));
    const save = screen.getByTestId('ed-persona-save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByTestId('ed-persona-count').textContent).toBe('모든 분야 일반');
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
    const me = await openProfile();
    fireEvent.click(within(me).getByTestId('ed-persona-add'));
    const form = await waitFor(() => screen.getByTestId('ed-persona-form'));
    fireEvent.change(screen.getByTestId('ed-persona-name'), { target: { value: '내 것' } });
    fireEvent.submit(form);
    expect(v.onAdd).toHaveBeenCalledWith('내 것', {});
  });

  it('removing asks once, and cancel is the button where the first touch was', async () => {
    const v = view([{ value: 'u-1', label: '내 조합' }]);
    mount({ persona: v.persona });
    const me = await openProfile();
    fireEvent.click(within(me).getByTestId('ed-persona-remove'));
    expect(v.onRemove).not.toHaveBeenCalled();
    const ask = me.querySelector('.ed-opt-ask')!;
    // the last button of the row (where the finger is) cancels
    expect([...ask.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['삭제', '취소']);
    fireEvent.click(within(me).getByTestId('ed-persona-remove-no'));
    expect(me.querySelector('.ed-opt-ask')).toBeNull();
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
    const me = await openProfile();
    fireEvent.click(within(me).getByTestId('ed-persona-remove'));
    fireEvent.click(within(me).getByTestId('ed-persona-remove-yes'));
    await waitFor(() =>
      expect(within(me).getByTestId('ed-persona-said').textContent).toBe('이미 지워진 맞춤입니다.')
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
    const me = await openProfile();
    expect(within(me).queryByTestId('ed-persona-add')).toBeNull();
    expect(within(me).getByTestId('ed-persona-full').textContent).toContain(
      '맞춤은 2개까지 만들 수 있습니다'
    );
  });

  it('without the setting from the server there is no persona section', async () => {
    mount();
    const me = await openProfile();
    expect(within(me).queryByTestId('ed-personas')).toBeNull();
    expect(within(me).queryByTestId('ed-persona-add')).toBeNull();
  });
});
