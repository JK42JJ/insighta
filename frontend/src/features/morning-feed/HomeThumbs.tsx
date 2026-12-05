import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { secondLabel } from '@/features/morning-feed/home-source-model';
import { youtubeThumb } from '@/features/morning-feed/feed-format';

/*
 * The home's evidence thumbnails (design "Insighta Home Concept v12" 12a, 2026-12-05), in place of
 * the number picture: one 16:9 thumbnail of the shown brief's evidence videos at a time, the next
 * one peeking at the right edge, its channel and cited second under it and "k / n" on the row
 * below. A sideways swipe moves to the next or previous one (the thumbnail follows the finger, the
 * neighbour slides in after it; past either end it gives a little and comes back); a tap opens
 * that video's screen. The gesture is the home's (WatchHome decides between this and its own
 * up/down swipe and calls the handle).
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
/** Between the thumbnail and the one peeking after it. */
const PEEK_GAP_PX = 12;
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
  const hero = useRef<HTMLButtonElement>(null);
  const peek = useRef<HTMLDivElement>(null);
  const peekImg = useRef<HTMLImageElement>(null);
  const dir = useRef<0 | 1 | -1>(0);
  const busy = useRef(false);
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
  const next = p.evidence[idx + 1];
  const gap = p.heroW + PEEK_GAP_PX;
  const shownRef = useRef(p.onShown);
  shownRef.current = p.onShown;
  const curId = cur?.videoId;
  useEffect(() => {
    shownRef.current?.(cur);
    // only when the shown video changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curId]);

  /** The peeking card at rest: the next video at the right edge, none after the last. */
  const rest = (): void => {
    const el = peek.current;
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = 'translateX(' + gap.toFixed(1) + 'px)';
    if (peekImg.current && next) peekImg.current.src = youtubeThumb(next.videoId);
    el.style.visibility = next ? 'visible' : 'hidden';
  };

  useImperativeHandle(ref, () => ({
    canSwipe: () => n > 1 && !busy.current,
    start: () => {
      dir.current = 0;
      if (hero.current) hero.current.style.transition = 'none';
      if (peek.current) peek.current.style.transition = 'none';
    },
    drag: (dx: number) => {
      const h = hero.current;
      const k = peek.current;
      if (!h || !k) return;
      const d: 1 | -1 = dx < 0 ? 1 : -1;
      const to = idx + d;
      const edge = to < 0 || to >= n;
      if (d !== dir.current) {
        dir.current = d;
        if (edge) k.style.visibility = 'hidden';
        else {
          if (peekImg.current) peekImg.current.src = youtubeThumb(p.evidence[to]!.videoId);
          k.style.visibility = 'visible';
        }
      }
      h.style.transform = 'translateX(' + (edge ? dx * EDGE_GIVE : dx).toFixed(1) + 'px)';
      if (!edge) k.style.transform = 'translateX(' + (dx + d * gap).toFixed(1) + 'px)';
    },
    end: (go: boolean) => {
      const h = hero.current;
      const k = peek.current;
      const d = dir.current || 1;
      const to = idx + d;
      const edge = to < 0 || to >= n;
      if (!h || !k) return;
      if (reducedMotion()) {
        h.style.transform = '';
        if (go && !edge) setAt(to);
        window.requestAnimationFrame(rest);
        return;
      }
      const tr = 'transform ' + SETTLE_MS + 'ms ' + SETTLE_EASE;
      h.style.transition = tr;
      k.style.transition = tr;
      busy.current = true;
      if (!go || edge) {
        h.style.transform = 'translateX(0px)';
        k.style.transform = 'translateX(' + (d * gap).toFixed(1) + 'px)';
        window.setTimeout(() => {
          busy.current = false;
          rest();
        }, SETTLE_MS);
        return;
      }
      h.style.transform = 'translateX(' + (-d * gap).toFixed(1) + 'px)';
      k.style.transform = 'translateX(0px)';
      window.setTimeout(() => {
        setAt(to);
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => {
            h.style.transition = 'none';
            h.style.transform = '';
            busy.current = false;
            rest();
          })
        );
      }, SETTLE_MS);
    },
  }));

  const box = {
    left: SIDE_PX + 'px',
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
        {cur ? (
          <>
            <div
              ref={peek}
              className="mf-home-thumb mf-home-thumb-peek"
              aria-hidden="true"
              style={{
                ...box,
                transform: 'translateX(' + gap.toFixed(1) + 'px)',
                visibility: next ? 'visible' : 'hidden',
              }}
            >
              <img
                ref={peekImg}
                alt=""
                draggable={false}
                src={next ? youtubeThumb(next.videoId) : undefined}
              />
            </div>
            <button
              ref={hero}
              type="button"
              className="mf-home-thumb"
              data-press="soft"
              data-testid="mf-home-thumb"
              aria-label={captionOf(cur) + ' 영상 보기'}
              style={box}
              onClick={() => p.onPick(cur)}
            >
              <img key={cur.videoId} alt="" draggable={false} src={youtubeThumb(cur.videoId)} />
            </button>
            <div
              className="mf-home-thumb-cap"
              data-testid="mf-home-thumb-cap"
              style={{ left: box.left, width: box.width, top: p.captionTop.toFixed(1) + 'px' }}
            >
              {captionOf(cur)}
            </div>
          </>
        ) : p.waiting ? (
          <div className="mf-home-thumb mf-home-thumb-wait" aria-hidden="true" style={box} />
        ) : null}
      </div>
      <div className="mf-home-thumbs-row">
        <span className="mf-home-thumbs-n" data-testid="mf-home-thumbs-n">
          {n > 0 ? idx + 1 + ' / ' + n : ''}
        </span>
      </div>
    </div>
  );
});
