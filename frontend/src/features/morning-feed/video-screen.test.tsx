import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { UsedPart } from '@/features/morning-feed/brief-sentences';
import type { SourcePlayerHandle, SourceTarget } from '@/features/morning-feed/SourcePlayer';

// the real player loads the YouTube iframe API; the mock shows what it was asked to play
vi.mock('@/features/morning-feed/SourcePlayer', () => ({
  SourcePlayer: ({ target }: { target: SourceTarget }) => (
    <div
      data-testid="player"
      data-video={target.videoId}
      data-t={String(target.t)}
      data-key={String(target.key)}
      data-sid={target.sid ?? ''}
    />
  ),
}));

import { VideoScreen, type VideoScreenProps } from '@/features/morning-feed/VideoScreen';
import { activeRow, videoRows } from '@/features/morning-feed/video-screen-model';

const VIDEOS = [
  { videoId: 'aaa', channel: '채널 A', title: '첫 영상 제목' },
  { videoId: 'bbb', channel: '채널 B', title: '둘째 영상 제목' },
  { videoId: 'ccc', channel: '채널 C', title: '셋째 영상 제목' },
];

const PARTS: Record<string, UsedPart[]> = {
  aaa: [
    { sentenceId: 's2', text: '나중 문장', t: 294, more: [] },
    { sentenceId: 's1', text: '앞 문장', t: 210, more: [235] },
  ],
  bbb: [{ sentenceId: 's3', text: '둘째 영상 문장', t: 65, more: [] }],
  ccc: [],
};

function setup(over: Partial<VideoScreenProps> = {}) {
  const onIndex = vi.fn();
  const handle: { current: SourcePlayerHandle | null } = { current: null };
  const props: VideoScreenProps = {
    domainTitle: '기술·개발',
    videos: VIDEOS,
    index: 0,
    startT: 210,
    parts: (id) => PARTS[id] ?? [],
    onIndex,
    handle,
    onWatched: vi.fn(),
    bottomRoom: 98,
    ...over,
  };
  const view = render(<VideoScreen {...props} />);
  return { ...view, onIndex, handle, props };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('videoRows', () => {
  it('lists one row per cited second, ascending', () => {
    expect(videoRows(PARTS.aaa!)).toEqual([
      { t: 210, text: '앞 문장', sentenceId: 's1' },
      { t: 235, text: '앞 문장', sentenceId: 's1' },
      { t: 294, text: '나중 문장', sentenceId: 's2' },
    ]);
  });

  it('is empty for no parts', () => {
    expect(videoRows([])).toEqual([]);
  });
});

describe('activeRow', () => {
  const rows = videoRows(PARTS.aaa!);

  it('is -1 before the first cited second', () => {
    expect(activeRow(rows, 0)).toBe(-1);
    expect(activeRow(rows, 209.9)).toBe(-1);
  });

  it('is the latest row at or before the position', () => {
    expect(activeRow(rows, 210)).toBe(0);
    expect(activeRow(rows, 240)).toBe(1);
    expect(activeRow(rows, 1000)).toBe(2);
  });

  it('takes the last of rows with the same second', () => {
    const same = videoRows([
      { sentenceId: 'x', text: 'x', t: 30, more: [] },
      { sentenceId: 'y', text: 'y', t: 30, more: [] },
    ]);
    expect(activeRow(same, 31)).toBe(1);
  });
});

describe('VideoScreen', () => {
  it('shows domain, count, channel, title, rows and the next video', () => {
    setup();
    expect(screen.getByText('기술·개발')).toBeTruthy();
    expect(screen.getByTestId('mf-vd-count').textContent).toBe('1 / 3');
    expect(screen.getByText('채널 A')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '첫 영상 제목' })).toBeTruthy();
    expect(screen.getByText('이 브리프에 쓴 부분')).toBeTruthy();
    const rows = document.querySelectorAll('.mf-vd-row');
    expect([...rows].map((r) => r.querySelector('.mf-vd-row-t')?.textContent)).toEqual([
      '3:30',
      '3:55',
      '4:54',
    ]);
    // the start second lights its row and is the time label until the player has played
    expect(rows[0]!.getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('mf-vd-time').textContent).toBe('3:30');
    expect(screen.getByText('채널 B')).toBeTruthy();
    expect(screen.getByText('둘째 영상 제목')).toBeTruthy();
    expect(screen.getByText('쓰인 부분 1:05')).toBeTruthy();
    const player = screen.getByTestId('player');
    expect(player.dataset.video).toBe('aaa');
    expect(player.dataset.t).toBe('210');
  });

  it('plays from the tapped row second with a new key', () => {
    setup();
    const before = Number(screen.getByTestId('player').dataset.key);
    fireEvent.click(screen.getByText('나중 문장'));
    const player = screen.getByTestId('player');
    expect(player.dataset.t).toBe('294');
    expect(player.dataset.sid).toBe('s2');
    expect(Number(player.dataset.key)).toBeGreaterThan(before);
    expect(screen.getByTestId('mf-vd-time').textContent).toBe('4:54');
    const rows = document.querySelectorAll('.mf-vd-row');
    expect(rows[2]!.getAttribute('aria-current')).toBe('true');
  });

  it('wraps next on the last video to the first, prev on the first to the last', () => {
    const { onIndex, rerender, props } = setup({ index: 2, startT: 0 });
    expect(screen.getByTestId('mf-vd-count').textContent).toBe('3 / 3');
    fireEvent.click(screen.getByRole('button', { name: '다음 영상' }));
    expect(onIndex).toHaveBeenLastCalledWith(0);
    // the bottom button shows the first video as the next one and also wraps
    fireEvent.click(screen.getByText('첫 영상 제목').closest('button')!);
    expect(onIndex).toHaveBeenLastCalledWith(0);
    rerender(<VideoScreen {...props} index={0} startT={210} />);
    fireEvent.click(screen.getByRole('button', { name: '이전 영상' }));
    expect(onIndex).toHaveBeenLastCalledWith(2);
  });

  it('loads the new video at the new start second when the parent changes index', () => {
    const { rerender, props } = setup();
    const before = Number(screen.getByTestId('player').dataset.key);
    rerender(<VideoScreen {...props} index={1} startT={65} />);
    const player = screen.getByTestId('player');
    expect(player.dataset.video).toBe('bbb');
    expect(player.dataset.t).toBe('65');
    expect(Number(player.dataset.key)).toBeGreaterThan(before);
    expect(screen.getByTestId('mf-vd-count').textContent).toBe('2 / 3');
  });

  it('reads the player position once a second for the time label and the lit row', () => {
    vi.useFakeTimers();
    const { handle } = setup();
    handle.current = { pause: vi.fn(), position: () => 240 };
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId('mf-vd-time').textContent).toBe('4:00');
    const rows = document.querySelectorAll('.mf-vd-row');
    expect(rows[1]!.getAttribute('aria-current')).toBe('true');
  });
});
