import { useEffect, useState } from 'react';

import {
  SourcePlayer,
  type SourcePlayerHandle,
  type SourceTarget,
} from '@/features/morning-feed/SourcePlayer';
import type { PlayRange } from '@/features/morning-feed/play-range';
import { stampOf } from '@/features/morning-feed/watch-page-model';
import { youtubeThumbHd } from '@/features/morning-feed/feed-format';
import { thumbnailImgHandlers } from '@/shared/lib/image-utils';
import './source-sheet.css';
import './dock-player.css';

/*
 * The brief's player at the top of the article (design "Insighta Home Concept v12" 기사,
 * 2026-12-05): a sentence's tap docks the video over the text at the screen's width and plays that
 * part at once; the text goes on below it. Under the player one row: the channel and where the
 * video is, its title and a chevron (the row opens the video screen at the same second), then the
 * video-screen and close buttons. The design draws those two buttons on the video's corners; they
 * sit in the row here because YouTube's required minimum functionality allows nothing drawn over
 * a shown player.
 */

export interface DockPlayerProps {
  target: SourceTarget;
  channel: string;
  title: string;
  player: { current: SourcePlayerHandle | null };
  /** The video screen, at the second the player is at. */
  onFull: () => void;
  onClose: () => void;
  onWatched: (videoId: string, seconds: number) => void;
  onRange: (r: PlayRange, sid: string | undefined) => void;
}

/** How often the row's second follows the player (ms). */
const TICK_MS = 1000;

export function DockPlayer(p: DockPlayerProps): JSX.Element {
  const [sec, setSec] = useState(p.target.t);
  useEffect(() => {
    setSec(p.target.t);
    const id = window.setInterval(() => {
      const at = p.player.current?.position();
      if (at != null) setSec(at);
    }, TICK_MS);
    return () => window.clearInterval(id);
    // a new target starts the row at its second
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.target.key]);

  return (
    <div
      className="mf-dock"
      role="region"
      aria-label={'출처 영상: ' + p.title}
      data-testid="mf-dock"
    >
      <div className="mf-dock-video">
        <img
          className="mf-dock-thumb"
          src={youtubeThumbHd(p.target.videoId)}
          {...thumbnailImgHandlers}
          alt=""
          draggable={false}
        />
        <SourcePlayer
          target={p.target}
          live
          handle={p.player}
          onWatched={p.onWatched}
          onRange={p.onRange}
        />
      </div>
      <div className="mf-dock-row">
        <button
          type="button"
          className="mf-dock-line"
          data-press="row"
          data-testid="mf-dock-line"
          aria-label="영상 화면으로"
          onClick={p.onFull}
        >
          <span className="mf-dock-at" data-testid="mf-dock-at">
            {[p.channel, stampOf(sec)].filter((x) => x).join(' · ')}
          </span>
          <span className="mf-dock-title">{p.title}</span>
          <svg
            className="mf-dock-chev"
            width="12"
            height="12"
            viewBox="0 0 10 10"
            aria-hidden="true"
          >
            <path d="M3.5 2L6.5 5L3.5 8" />
          </svg>
        </button>
        <button
          type="button"
          className="mf-dock-icon"
          data-press="icon"
          data-testid="mf-dock-full"
          aria-label="영상 화면으로"
          onClick={p.onFull}
        >
          <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M8.5 2h3.5v3.5M5.5 12H2V8.5M12 2L8 6M2 12l4-4" />
          </svg>
        </button>
        <button
          type="button"
          className="mf-dock-icon"
          data-press="icon"
          data-testid="mf-dock-close"
          aria-label="닫기"
          onClick={p.onClose}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
