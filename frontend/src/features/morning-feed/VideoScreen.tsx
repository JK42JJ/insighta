import { useEffect, useRef, useState, type CSSProperties } from 'react';

import type { UsedPart } from '@/features/morning-feed/brief-sentences';
import { activeRow, videoRows, type VideoRow } from '@/features/morning-feed/video-screen-model';
import { youtubeThumb } from '@/features/morning-feed/feed-format';
import { secondLabel } from '@/features/morning-feed/home-source-model';
import type { PlayRange } from '@/features/morning-feed/play-range';
import {
  SourcePlayer,
  type SourcePlayerHandle,
  type SourceTarget,
} from '@/features/morning-feed/SourcePlayer';

import './video-screen.css';

/**
 * @deprecated James 2026-12-06: the app shows the earlier watch feed (PageWatch) as its video
 * screen. Kept for its tests and a return.
 *
 * The video screen of design v12 ("영상"):the brief's source videos one at a time on a dark
 * ground. Head: domain and "k / n" with previous / next. Under it the channel, the player (the
 * shared SourcePlayer, no overlay of its own), the title and the parts of the video the brief
 * cites; tapping a part plays from its second. The bottom button opens the next video. Previous,
 * next and the bottom button wrap around. The parent owns the shown index and the start second.
 */

export interface VideoScreenVideo {
  videoId: string;
  channel: string;
  title: string;
}

export interface VideoScreenProps {
  domainTitle: string;
  /** The brief's videos in order. */
  videos: VideoScreenVideo[];
  /** The shown video. */
  index: number;
  /** Second to start at. */
  startT: number;
  parts: (videoId: string) => UsedPart[];
  /** Previous / next / bottom button. The parent sets the new index and its start second. */
  onIndex: (index: number) => void;
  /** The parent reads the position when leaving to the article. */
  handle: { current: SourcePlayerHandle | null };
  onWatched: (videoId: string, seconds: number) => void;
  onRange?: (r: PlayRange, sid: string | undefined) => void;
  /** px kept free at the bottom for the app's bottom menu */
  bottomRoom: number;
}

/** How often the player's position is read for the time label and the lit row. */
const POSITION_POLL_MS = 1000;
const USED_LABEL = '쓰인 부분';
const LIST_SEPARATOR = ', ';

function wrap(i: number, n: number): number {
  return n > 0 ? ((i % n) + n) % n : 0;
}

function Chevron({ d, size }: { d: string; size: 'sm' | 'md' }): JSX.Element {
  return (
    <svg
      className={size === 'sm' ? 'mf-vd-chev' : 'mf-vd-chev mf-vd-chev--up'}
      viewBox={size === 'sm' ? '0 0 14 14' : '0 0 18 18'}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const PATH_PREV = 'M9 2.5L4.5 7L9 11.5';
const PATH_NEXT = 'M5 2.5L9.5 7L5 11.5';
const PATH_UP = 'M4 11.5L9 6.5L14 11.5';

export function VideoScreen({
  domainTitle,
  videos,
  index,
  startT,
  parts,
  onIndex,
  handle,
  onWatched,
  onRange,
  bottomRoom,
}: VideoScreenProps): JSX.Element | null {
  const n = videos.length;
  const k = wrap(index, n);
  const cur = videos[k];
  const nextK = wrap(k + 1, n);
  const nx = videos[nextK];
  const curId = cur?.videoId ?? '';

  const [target, setTarget] = useState<SourceTarget>({ videoId: curId, t: startT, key: 0 });
  const [sec, setSec] = useState(startT);
  // a new video or start second from the parent plays from that second (derived during render)
  const wanted = curId + '|' + startT;
  const [seen, setSeen] = useState(wanted);
  if (seen !== wanted) {
    setSeen(wanted);
    setTarget((p) => ({ videoId: curId, t: startT, key: p.key + 1 }));
    setSec(startT);
  }

  const startRef = useRef(target.t);
  startRef.current = target.t;
  useEffect(() => {
    const id = window.setInterval(() => {
      const p = handle.current?.position();
      setSec(p ?? startRef.current);
    }, POSITION_POLL_MS);
    return () => window.clearInterval(id);
  }, [handle, target.key]);

  if (!cur) return null;

  const rows = videoRows(parts(cur.videoId));
  const lit = activeRow(rows, sec);
  const nextUsed = nx ? videoRows(parts(nx.videoId)).map((r) => secondLabel(r.t)) : [];
  const playRow = (r: VideoRow): void => {
    setTarget((p) => ({ videoId: cur.videoId, t: r.t, key: p.key + 1, sid: r.sentenceId }));
    setSec(r.t);
  };
  const thumb = youtubeThumb(cur.videoId);
  const nextThumb = nx ? youtubeThumb(nx.videoId) : undefined;

  return (
    <section
      className="mf-vd"
      data-testid="mf-video"
      aria-label={domainTitle + ' 영상'}
      style={{ '--vd-room': bottomRoom + 'px' } as CSSProperties}
    >
      <div className="mf-vd-head">
        <span className="mf-vd-domain">{domainTitle}</span>
        <span className="mf-vd-nav">
          <button
            type="button"
            className="mf-vd-step"
            aria-label="이전 영상"
            onClick={() => onIndex(wrap(k - 1, n))}
          >
            <Chevron d={PATH_PREV} size="sm" />
          </button>
          <span className="mf-vd-count" data-testid="mf-vd-count">
            {k + 1} / {n}
          </span>
          <button
            type="button"
            className="mf-vd-step"
            aria-label="다음 영상"
            onClick={() => onIndex(nextK)}
          >
            <Chevron d={PATH_NEXT} size="sm" />
          </button>
        </span>
      </div>
      {/* the second sits in this row: YouTube allows nothing drawn over a shown player (the design
          puts it on the video's corner) */}
      <div className="mf-vd-channel">
        <span>{cur.channel}</span>
        <span className="mf-vd-time" data-testid="mf-vd-time">
          {secondLabel(sec)}
        </span>
      </div>
      <div className="mf-vd-player">
        {thumb ? <img className="mf-vd-player-thumb" src={thumb} alt="" /> : null}
        <SourcePlayer
          target={target}
          live
          handle={handle}
          onWatched={onWatched}
          onRange={onRange}
        />
      </div>
      <div className="mf-vd-body">
        <h2 className="mf-vd-title">{cur.title}</h2>
        <div className="mf-vd-used-head">이 브리프에 쓴 부분</div>
        {rows.map((r, i) => (
          <button
            key={r.sentenceId + '-' + r.t + '-' + i}
            type="button"
            className="mf-vd-row"
            data-lit={i === lit ? '' : undefined}
            aria-current={i === lit ? 'true' : undefined}
            onClick={() => playRow(r)}
          >
            <span className="mf-vd-row-t">{secondLabel(r.t)}</span>
            <span className="mf-vd-row-text">{r.text}</span>
          </button>
        ))}
      </div>
      {nx ? (
        <button type="button" className="mf-vd-next" onClick={() => onIndex(nextK)}>
          <span className="mf-vd-next-thumb">
            {nextThumb ? <img src={nextThumb} alt="" /> : null}
          </span>
          <span className="mf-vd-next-text">
            <span className="mf-vd-next-sub">{nx.channel}</span>
            <span className="mf-vd-next-title">{nx.title}</span>
            {nextUsed.length > 0 ? (
              <span className="mf-vd-next-sub mf-vd-num">
                {USED_LABEL} {nextUsed.join(LIST_SEPARATOR)}
              </span>
            ) : null}
          </span>
          <Chevron d={PATH_UP} size="md" />
        </button>
      ) : null}
    </section>
  );
}
