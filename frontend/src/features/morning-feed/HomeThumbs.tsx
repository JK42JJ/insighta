import { forwardRef, Fragment, useEffect, useImperativeHandle, useRef, useState } from 'react';

import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { secondLabel } from '@/features/morning-feed/home-source-model';
import { youtubeThumbHd } from '@/features/morning-feed/feed-format';
import { thumbnailImgHandlers } from '@/shared/lib/image-utils';

/*
 * The home's evidence thumbnails (design "Insighta Home Concept v12" 12a, 2026-12-05), in place of
 * the number picture: one 16:9 thumbnail of the shown brief's evidence videos at a time, the
 * column's whole width (James 2026-12-06), its channel and cited second under it and "k / n" on
 * the row below. A sideways swipe moves to the next or previous one: the thumbnail follows the
 * finger and the next one comes in from the screen's edge after it; past either end it gives a
 * little and comes back. A tap opens that video's screen. The gesture is the home's (WatchHome
 * decides between this and its own up/down swipe and calls the handle).
 *
 * All the thumbnails are laid on one rail and stay mounted; a swipe only moves the rail, so no
 * picture is swapped or loaded again while it is on screen (James 2026-12-06: 꾸뻑거림).
 */

export interface HomeThumbsHandle {
  /** There is a neighbour to swipe to (more than one video). */
  canSwipe: () => boolean;
  start: () => void;
  drag: (dx: number) => void;
  /** Ends the swipe: true = move on in its direction. */
  end: (go: boolean) => void;
}

interface Props {
  /** The brief the videos are of: a new one starts again at its first video. */
  briefKey: string;
  evidence: HomeEvidence[];
  /** The videos are not read yet: an empty card in the thumbnail's place. */
  waiting: boolean;
  heroW: number;
  heroH: number;
  figH: number;
  captionTop: number;
  hidden: boolean;
  onPick: (video: HomeEvidence) => void;
  /** The thumbnail shown changed (the app menu's video opens that one). */
  onShown?: (video: HomeEvidence | undefined) => void;
}

/** The column's side padding: the thumbnail starts there, the strip is the screen's width. */
const SIDE_PX = 22;
/**
 * Between one thumbnail and the next on the rail: the next waits outside the screen, its 2 px ring
 * and shadow too (at SIDE_PX alone the ring showed at the screen's right edge).
 */
const RAIL_GAP_PX = SIDE_PX + 10;
/** Past the first or last video the thumbnail follows the finger this much. */
const EDGE_GIVE = 0.28;
const SETTLE_MS = 300;
const SETTLE_EASE = 'cubic-bezier(.2,.8,.2,1)';

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function captionOf(v: HomeEvidence | undefined): string {
  if (!v) return '';
  return v.t === undefined ? v.channel : v.channel + ' · ' + secondLabel(v.t);
}

export const HomeThumbs = forwardRef<HomeThumbsHandle, Props>(function HomeThumbs(p, ref) {
  const [at, setAt] = useState(0);
  const [keyOf, setKeyOf] = useState(p.briefKey);
  const rail = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const timer = useRef(0);
  /** The swipe's last distance (its sign is its direction). */
  const lastDx = useRef(0);
  // another brief: from its first video again (during render, so the old index never shows)
  let idx = at;
  if (keyOf !== p.briefKey) {
    setKeyOf(p.briefKey);
    setAt(0);
    idx = 0;
  }
  const n = p.evidence.length;
  idx = Math.min(idx, Math.max(0, n - 1));
  const cur = p.evidence[idx];
  const gap = p.heroW + RAIL_GAP_PX;
  const shownRef = useRef(p.onShown);
  shownRef.current = p.onShown;
  const curId = cur?.videoId;
  useEffect(() => {
    shownRef.current?.(cur);
    // only when the shown video changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curId]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const place = (x: number, ms: number): void => {
    const el = rail.current;
    if (!el) return;
    el.style.transition = ms > 0 ? 'transform ' + ms + 'ms ' + SETTLE_EASE : 'none';
    el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)';
  };

  useImperativeHandle(ref, () => ({
    canSwipe: () => n > 1 && !busy.current,
    start: () => {
      window.clearTimeout(timer.current);
      lastDx.current = 0;
      place(-idx * gap, 0);
    },
    drag: (dx: number) => {
      lastDx.current = dx;
      const to = idx + (dx < 0 ? 1 : -1);
      const edge = to < 0 || to >= n;
      place(-idx * gap + (edge ? dx * EDGE_GIVE : dx), 0);
    },
    end: (go: boolean) => {
      if (!rail.current) return;
      const d = lastDx.current < 0 ? 1 : -1;
      const to = idx + d;
      const move = go && to >= 0 && to < n;
      const still = reducedMotion();
      place(-(move ? to : idx) * gap, still ? 0 : SETTLE_MS);
      if (move) setAt(to);
      if (still) return;
      busy.current = true;
      timer.current = window.setTimeout(() => {
        busy.current = false;
        place(-(move ? to : idx) * gap, 0);
      }, SETTLE_MS);
    },
  }));

  const box = {
    width: p.heroW.toFixed(1) + 'px',
    height: p.heroH.toFixed(1) + 'px',
  };
  return (
    <div
      className="mf-home-thumbs"
      data-testid="mf-home-thumbs"
      style={{ visibility: p.hidden ? 'hidden' : 'visible' }}
    >
      <div className="mf-home-thumbs-strip" style={{ height: p.figH.toFixed(1) + 'px' }}>
        {n > 0 ? (
          <div
            ref={rail}
            className="mf-home-thumbs-rail"
            style={{ transform: 'translate3d(' + (-idx * gap).toFixed(1) + 'px,0,0)' }}
          >
            {p.evidence.map((v, i) => {
              const on = i === idx;
              const left = (SIDE_PX + i * gap).toFixed(1) + 'px';
              return (
                <Fragment key={v.videoId + ':' + i}>
                  <button
                    type="button"
                    className="mf-home-thumb"
                    data-press={on ? 'soft' : undefined}
                    data-testid={on ? 'mf-home-thumb' : undefined}
                    aria-label={captionOf(v) + ' 영상 보기'}
                    aria-hidden={on ? undefined : true}
                    tabIndex={on ? 0 : -1}
                    style={{ ...box, left }}
                    onClick={on ? () => p.onPick(v) : undefined}
                  >
                    <img
                      alt=""
                      draggable={false}
                      decoding="async"
                      src={youtubeThumbHd(v.videoId)}
                      {...thumbnailImgHandlers}
                    />
                  </button>
                  <div
                    className="mf-home-thumb-cap"
                    data-testid={on ? 'mf-home-thumb-cap' : undefined}
                    aria-hidden={on ? undefined : true}
                    style={{ left, width: box.width, top: p.captionTop.toFixed(1) + 'px' }}
                  >
                    {v.title}
                  </div>
                </Fragment>
              );
            })}
          </div>
        ) : p.waiting ? (
          <div
            className="mf-home-thumb mf-home-thumb-wait"
            aria-hidden="true"
            style={{ ...box, left: SIDE_PX + 'px' }}
          />
        ) : null}
      </div>
      <div className="mf-home-thumbs-row">
        <span className="mf-home-thumbs-ch" data-testid="mf-home-thumbs-ch">
          {captionOf(p.evidence[idx])}
        </span>
        <span className="mf-home-thumbs-n" data-testid="mf-home-thumbs-n">
          {n > 0 ? idx + 1 + ' / ' + n : ''}
        </span>
      </div>
    </div>
  );
});
