import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { youtubeThumb } from '@/features/morning-feed/feed-format';
import {
  EVIDENCE_GROW,
  evidenceCells,
  numberCells,
  numberText,
  sideFade,
  type Box,
} from '@/features/morning-feed/home-figure-model';
import { secondLabel, type HomeEvidence } from '@/features/morning-feed/home-source-model';
import './watch-home.css';

/*
 * The home's number picture (design "Insighta Home Concept v9" 10a, 2026-12-03 version). Under
 * the button, the full width of the screen: the number of videos the shown brief was made from,
 * written with small 16:9 cells (one per video), fading out to both sides and downwards like a
 * ground; the brief's videos are coloured cells among them, spread along the number. Under it, a
 * row of the videos' small thumbnails, always there (from 6 videos 4 at a time, with arrows).
 * A thumbnail opens the brief at the first line that cites the video, with the player under it
 * (James 2026-12-03; the design's large picture that went to YouTube is not used). The number
 * itself does nothing when tapped.
 *
 * Motion: the number fades in (450 ms) and stands; the thumbnails fade in one after another.
 * Reduced motion: drawn at once. A brief without the number (the server gives none) shows nothing
 * here: the design has no other screen for it (James 2026-12-02).
 * Colours are the home's tokens (watch-home.css), read from the element.
 */

/** The picture's height when none is given (design at 390 x 844). */
export const FIGURE_H = 170;
/** The number's place: margins (px) and where its foot is. */
const SIDE_PAD = 20;
const TOP_PAD = 44;
const FOOT_UP = 38;
/** A short number is not drawn larger than a four-digit one by more than this per digit missing. */
const SHORT_GROWTH = 0.07;
const FONT_WEIGHT = 700;
const FONT_TRY_PX = 150;
const FONT_WAIT_MS = 1500;
/** The row under the picture with "n / N" while the large picture is open (24 + 2). */
export const COUNT_ROW_H = 26;
const FIGURE_W_DEFAULT = 390;
/** The design starts the picture this long after the screen opened (componentDidMount 350 ms). */
const START_MS = 350;
const INTRO_MS = 450;
/** The large picture opening or closing (design figTap). */
const HERO_MS = 420;
/** The large picture: at most this high on the design's 390 px screen, and this much under the picture's top. */
const HERO_MAX_H = 144;
const HERO_TOP = 4;
/** Room the caption under the large picture needs. */
const HERO_CAPTION_ROOM = 26;
/** A swipe to the left brings the large picture in from this share of the width to the right. */
const HERO_SLIDE_FROM = 0.6;
/** The arrows beside the large picture: their touch area (px). */
const ARROW_HIT = 44;
/** A sideways move this long (px) is a swipe; the click that ends it is dropped this long (ms). */
const SWIPE_PX = 28;
const SWIPE_CLICK_MS = 350;
/** Under the number's foot: the cells fade to this, and a short reflection. */
const FOOT_ALPHA = 0.55;
const REFLECT_ALPHA = 0.34;
const REFLECT_PX = 32;
/** An evidence cell's glow, around it (share of its width). */
const GLOW_REACH = 1.9;
const GLOW_ALPHA = 0.32;
/** Evidence cells are as wide as this at full size (their rounding and fade follow it). */
const GROWN_W = 40;
const RADIUS_MIN = 1.5;
const RADIUS_GROW = 8.5;

export interface HomeSourceFigureProps {
  /** Names the brief (field and date). */
  briefKey: string;
  /** Videos the brief was made from (the server's count); absent = not known. */
  seen?: number;
  evidence: HomeEvidence[];
  /** The home is not drawn yet (its fonts): the picture waits with it. */
  hidden?: boolean;
  /** The picture's height (home-layout-model); the thumbnail row comes under it. */
  height?: number;
  /** The large picture was tapped: that video's line in the brief. */
  onPick?: (v: HomeEvidence) => void;
  /** A sideways swipe asks for the next (1) or previous (-1) domain. */
  onDomain?: (steps: 1 | -1) => void;
}

interface Tones {
  cellTop: string;
  cellFoot: string;
  evFrom: string;
  evTo: string;
}

function tonesOf(el: Element): Tones {
  const css = getComputedStyle(el);
  const v = (name: string): string => css.getPropertyValue(name).trim();
  return {
    cellTop: v('--h-fig-cell'),
    cellFoot: v('--h-fig-cell-foot'),
    evFrom: v('--h-fig-ev-light'),
    evTo: v('--h-dot-dark'),
  };
}

/** '#rrggbb' -> [r, g, b]; anything else -> null. */
function rgbOf(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixed(a: string, b: string, t: number): string {
  const x = rgbOf(a);
  const y = rgbOf(b);
  if (!x || !y) return a;
  return 'rgb(' + x.map((v, i) => Math.round(v + (y[i]! - v) * t)).join(',') + ')';
}
function withAlpha(hex: string, alpha: number): string {
  const x = rgbOf(hex);
  return x ? 'rgba(' + x.join(',') + ',' + alpha + ')' : hex;
}

const easeOut = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/**
 * The number while the large picture opens (to 1) or closes (to 0), u 0..1 (design figTap, 420 ms):
 * the cells go first and the coloured ones last; back, the coloured ones come first.
 */
function shotOf(to: 0 | 1, u: number): Shot {
  return to === 1
    ? { ground: 1 - easeOut(u * 1.8), ev: 1 - easeOut((u - 0.8) / 0.2) }
    : { ground: easeOut((u - 0.35) / 0.65), ev: easeOut(u / 0.15) };
}

function reducedMotion(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

interface Figure {
  /** The number's cells other than the evidence ones. */
  ground: Box[];
  /** Evidence cells in the number (grown). */
  ev: Box[];
  top: number;
  foot: number;
  /** Where the comma is (x from, x to): no reflection under it. */
  comma: [number, number] | null;
}

function fontOf(el: Element, px: number): string {
  return FONT_WEIGHT + ' ' + px + 'px ' + getComputedStyle(el).fontFamily;
}

/** The number laid out as cells in a w x h picture. */
function figureOf(el: Element, n: number, evidence: number, w: number, h: number): Figure | null {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  const str = numberText(n);
  c.font = fontOf(el, FONT_TRY_PX);
  const fit = (t: string): number => {
    const q = c.measureText(t);
    return Math.min(
      (w - 2 * SIDE_PAD) / (q.actualBoundingBoxLeft + q.actualBoundingBoxRight),
      (h - TOP_PAD) / q.actualBoundingBoxAscent
    );
  };
  const digits = str.replace(/[^0-9]/g, '').length;
  const px =
    FONT_TRY_PX * Math.min(fit(str), fit('8,888') * (1 + SHORT_GROWTH * Math.max(0, 4 - digits)));
  c.font = fontOf(el, px);
  const m = c.measureText(str);
  const foot = h - FOOT_UP;
  const left =
    (w - m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2 + m.actualBoundingBoxLeft;
  c.fillText(str, left, foot);
  const top = foot - m.actualBoundingBoxAscent;
  const data = c.getImageData(0, 0, w, h).data;
  const sample = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : data[((y | 0) * w + (x | 0)) * 4 + 3]!;
  const nc = numberCells(sample, w, h, n);
  const evIdx = evidenceCells(nc, evidence);
  const isEv = new Set(evIdx);
  const grow = nc.cw * EVIDENCE_GROW;
  const at = str.indexOf(',');
  const x0 = at < 0 ? 0 : left + c.measureText(str.slice(0, at)).width;
  return {
    ground: nc.cells.filter((_c, i) => !isEv.has(i)),
    ev: evIdx.map((i) => {
      const b = nc.cells[i]!;
      return [b[0], b[1], b[2] + grow, b[3] + grow * (9 / 16)] as Box;
    }),
    top,
    foot,
    comma: at < 0 ? null : [x0, x0 + c.measureText(',').width],
  };
}

/** How strongly the number's cells and the coloured cells are drawn (0..1 each). */
interface Shot {
  ground: number;
  ev: number;
}

function paint(
  c: CanvasRenderingContext2D,
  f: Figure,
  w: number,
  h: number,
  tones: Tones,
  s: Shot
): void {
  c.clearRect(0, 0, w, h);
  const intro = s.ground;
  if (intro > 0) {
    const span = Math.max(1, f.foot - f.top);
    for (const b of f.ground) {
      const cx = b[0] + b[2] / 2;
      const t = Math.min(1, Math.max(0, (b[1] - f.top) / span));
      const side = sideFade(cx, w);
      if (side <= 0) continue;
      // full in the upper half of the letters, down to FOOT_ALPHA at the foot
      const down = 1 - (1 - FOOT_ALPHA) * Math.max(0, (t - 0.5) / 0.5);
      c.fillStyle = mixed(tones.cellTop, tones.cellFoot, t);
      c.globalAlpha = intro * side * down;
      c.fillRect(b[0], b[1], b[2], b[3]);
      // the reflection under the foot, none under the comma (design 2026-12-03)
      if (b[1] + b[3] > f.foot + 1) continue;
      if (f.comma && cx >= f.comma[0] - 2 && cx <= f.comma[1] + 2) continue;
      const ry = 2 * f.foot + 4 - b[1] - b[3];
      const r = REFLECT_ALPHA * (1 - (ry - f.foot - 2) / REFLECT_PX);
      if (r > 0 && ry < h) {
        c.globalAlpha = intro * side * FOOT_ALPHA * Math.min(REFLECT_ALPHA, r);
        c.fillRect(b[0], ry, b[2], b[3]);
      }
    }
  }
  // the brief's videos, coloured cells in the number
  for (const [x, y, bw, bh] of f.ev) {
    const k = Math.min(1, bw / GROWN_W);
    const side = sideFade(x + bw / 2, w);
    const al = s.ev * (side + (1 - side) * k);
    if (al <= 0) continue;
    const cx = x + bw / 2;
    const cy = y + bh / 2;
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, bw * GLOW_REACH);
    glow.addColorStop(0, withAlpha(tones.evTo, GLOW_ALPHA));
    glow.addColorStop(1, withAlpha(tones.evTo, 0));
    c.globalAlpha = al * (1 - k);
    c.fillStyle = glow;
    c.fillRect(cx - bw * 2, cy - bw * 2, bw * 4, bw * 4);
    const fill = c.createLinearGradient(x, y, x + bw, y + bh);
    fill.addColorStop(0, tones.evFrom);
    fill.addColorStop(1, tones.evTo);
    c.globalAlpha = al;
    c.fillStyle = fill;
    c.beginPath();
    c.roundRect?.(x, y, bw, bh, RADIUS_MIN + RADIUS_GROW * k);
    if (!c.roundRect) c.rect(x, y, bw, bh);
    c.fill();
  }
  c.globalAlpha = 1;
}

export function HomeSourceFigure(p: HomeSourceFigureProps): JSX.Element | null {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(0);
  /** The large picture is open, and which video it shows. */
  const [open, setOpen] = useState(false);
  const [fi, setFi] = useState(0);
  const hero = useRef<HTMLDivElement>(null);
  /** Draws the number in a given state (set when the brief is laid out). */
  const drawRef = useRef<((s: Shot) => void) | null>(null);
  const figures = useRef(new Map<string, Figure | null>());
  const seq = useRef(0);
  const raf = useRef(0);
  const timers = useRef<number[]>([]);
  const played = useRef(false);
  const fig = useRef<Figure | null>(null);
  const h = Math.round(p.height ?? FIGURE_H);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = (): void => setW(Math.round(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const known = p.seen != null && p.seen > 0;
  const count = p.evidence.length;

  const stop = (): void => {
    seq.current += 1;
    cancelAnimationFrame(raf.current);
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  // one brief: lay it out, then the number fades in (or stands at once)
  useEffect(() => {
    stop();
    setOpen(false);
    setFi(0);
    drawRef.current = null;
    const cv = canvas.current;
    if (!known || w <= 0 || p.hidden || !cv || !box.current) return undefined;
    const id = seq.current;
    const host = box.current;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const c = cv.getContext('2d');
    if (!c) return undefined;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tones = tonesOf(host);
    const key = p.briefKey + '|' + p.seen + '|' + count + '|' + w + 'x' + h;
    const draw = (intro: number): void => {
      if (fig.current) paint(c, fig.current, w, h, tones, { ground: intro, ev: intro });
    };
    drawRef.current = (shot: Shot): void => {
      if (fig.current) paint(c, fig.current, w, h, tones, shot);
    };
    const go = (): void => {
      if (seq.current !== id) return;
      if (!figures.current.has(key)) figures.current.set(key, figureOf(host, p.seen!, count, w, h));
      fig.current = figures.current.get(key) ?? null;
      if (reducedMotion()) {
        draw(1);
        return;
      }
      played.current = true;
      const t0 = performance.now();
      const step = (now: number): void => {
        if (seq.current !== id) return;
        const u = Math.min(1, (now - t0) / INTRO_MS);
        draw(u);
        if (u < 1) raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    };
    const font = fontOf(host, 100);
    const loaded = document.fonts?.load ? document.fonts.load(font, '0123456789,') : null;
    const start = (): void => {
      timers.current.push(
        window.setTimeout(
          () => {
            if (seq.current === id) go();
          },
          played.current ? 0 : START_MS
        )
      );
    };
    if (loaded)
      void Promise.race([loaded, new Promise((r) => window.setTimeout(r, FONT_WAIT_MS))]).then(
        start,
        start
      );
    else start();
    // the number's font may come after the picture was laid out (a slow network, or the font's
    // stylesheet declared late): then lay the number out again in it, where the picture stands
    const relayout = (): void => {
      if (seq.current !== id || !fig.current) return;
      figures.current.set(key, figureOf(host, p.seen!, count, w, h));
      fig.current = figures.current.get(key) ?? null;
      draw(1);
    };
    document.fonts?.addEventListener?.('loadingdone', relayout);
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', relayout);
      stop();
    };
    // the brief, its numbers and the room; the callbacks are read when called
  }, [p.briefKey, p.seen, count, w, h, p.hidden, known]);

  const show = w > 0 && !p.hidden && known;
  const W = w || FIGURE_W_DEFAULT;
  const heroH = Math.max(0, Math.min((HERO_MAX_H * W) / FIGURE_W_DEFAULT, h - HERO_CAPTION_ROOM));
  const heroW = (heroH * 16) / 9;
  /** The number fades out while the large picture opens, and back while it closes. */
  const morph = (to: 0 | 1): void => {
    const draw = drawRef.current;
    if (!draw) return;
    stop();
    const id = seq.current;
    if (reducedMotion()) {
      draw(shotOf(to, 1));
      return;
    }
    const t0 = performance.now();
    const step = (now: number): void => {
      if (seq.current !== id) return;
      const u = Math.min(1, (now - t0) / HERO_MS);
      draw(shotOf(to, u));
      if (u < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  const close = (): void => {
    if (!open) return;
    setOpen(false);
    morph(0);
  };
  /** Opens the large picture at video k; `fromRight` = it slides in (a swipe to the left). */
  const openAt = (k: number, fromRight = false): void => {
    if (!count) return;
    const el = hero.current;
    if (!open && el && fromRight && !reducedMotion()) {
      el.style.transition = 'none';
      el.style.transform = 'translate(' + Math.round(W * HERO_SLIDE_FROM) + 'px,0px) scale(1)';
      void el.offsetWidth;
      el.style.transition = '';
      el.style.transform = '';
    }
    setFi(k);
    if (!open) {
      setOpen(true);
      morph(1);
    }
  };
  /** The number itself: opens the large picture, or closes it (design figTap). */
  const tapNumber = (): void => {
    if (!count || !drawRef.current) return;
    if (open) close();
    else openAt(fi);
  };
  // a sideways swipe on the picture (design v9 2026-12-04 fgUp): closed, left opens the first
  // video and right is the domain before; open, the next / previous video, past the last the next
  // domain and before the first it closes. Without the number, the domain only.
  const press = useRef<number | null>(null);
  const swipedAt = useRef(0);
  const onDown = (e: ReactPointerEvent): void => {
    press.current = e.clientX;
  };
  const onUp = (e: ReactPointerEvent): void => {
    const x0 = press.current;
    press.current = null;
    if (x0 == null) return;
    const d = e.clientX - x0;
    if (Math.abs(d) < SWIPE_PX) return;
    swipedAt.current = Date.now();
    if (!known || !count) {
      p.onDomain?.(d < 0 ? 1 : -1);
      return;
    }
    if (!open) {
      if (d > 0) p.onDomain?.(-1);
      else openAt(0, true);
      return;
    }
    if (d < 0) {
      if (fi < count - 1) setFi(fi + 1);
      else p.onDomain?.(1);
    } else if (fi > 0) setFi(fi - 1);
    else close();
  };
  /** The click that ends a swipe is not a tap. */
  const onClickCapture = (e: ReactMouseEvent): void => {
    if (Date.now() - swipedAt.current < SWIPE_CLICK_MS) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  const cur = p.evidence[Math.min(fi, Math.max(0, count - 1))];
  const curThumb = cur ? youtubeThumb(cur.videoId) : null;
  const caption = cur
    ? (cur.channel || cur.title) + (cur.t === undefined ? '' : ' · ' + secondLabel(cur.t))
    : '';
  const arrowTop = HERO_TOP + heroH / 2 - ARROW_HIT / 2;

  return (
    <div
      ref={box}
      className="mf-home-fig"
      data-testid="mf-home-fig"
      data-known={known ? '' : undefined}
      aria-hidden={show ? undefined : true}
      style={{ height: h + COUNT_ROW_H + 'px' }}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={() => (press.current = null)}
      onClickCapture={onClickCapture}
    >
      <div
        className="mf-home-fig-layer"
        style={{ visibility: show ? 'visible' : 'hidden', height: h + 'px' }}
      >
        {known ? (
          <canvas
            ref={canvas}
            className="mf-home-fig-canvas"
            data-testid="mf-home-fig-canvas"
            role="img"
            aria-label={numberText(p.seen!) + '편'}
            style={{ height: h + 'px' }}
            onClick={tapNumber}
          />
        ) : null}
        {known && cur ? (
          <>
            <div
              ref={hero}
              className="mf-home-hero"
              data-testid="mf-home-hero"
              data-open={open ? '' : undefined}
              role="button"
              tabIndex={open ? 0 : -1}
              aria-hidden={open ? undefined : true}
              aria-label={caption}
              onClick={() => p.onPick?.(cur)}
              style={{
                left: ((W - heroW) / 2).toFixed(1) + 'px',
                top: HERO_TOP + 'px',
                width: heroW.toFixed(1) + 'px',
                height: heroH.toFixed(1) + 'px',
              }}
            >
              {curThumb ? <img src={curThumb} alt="" draggable={false} /> : null}
              <button
                type="button"
                className="mf-home-hero-close"
                data-press="icon"
                data-testid="mf-home-hero-close"
                aria-label="닫기"
                tabIndex={open ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  close();
                }}
              >
                <span>
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
                  </svg>
                </span>
              </button>
            </div>
            <div
              className="mf-home-hero-cap"
              data-testid="mf-home-hero-cap"
              data-open={open ? '' : undefined}
              aria-hidden="true"
              style={{
                left: ((W - heroW) / 2).toFixed(1) + 'px',
                top: (heroH + HERO_TOP + 7).toFixed(1) + 'px',
                width: heroW.toFixed(1) + 'px',
              }}
            >
              {caption}
            </div>
            <button
              type="button"
              className="mf-home-hero-arrow"
              data-press="icon"
              data-testid="mf-home-hero-prev"
              aria-label="이전 근거"
              data-open={open ? '' : undefined}
              disabled={!open || fi === 0}
              style={{
                left: Math.max(0, (W - heroW) / 2 - ARROW_HIT - 2).toFixed(1) + 'px',
                top: arrowTop.toFixed(1) + 'px',
              }}
              onClick={() => setFi(Math.max(0, fi - 1))}
            >
              <span>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M9 2.5L4.5 7L9 11.5" />
                </svg>
              </span>
            </button>
            <button
              type="button"
              className="mf-home-hero-arrow"
              data-press="icon"
              data-testid="mf-home-hero-next"
              aria-label="다음 근거"
              data-open={open ? '' : undefined}
              disabled={!open || fi >= count - 1}
              style={{
                left: Math.min(W - ARROW_HIT, (W + heroW) / 2 + 2).toFixed(1) + 'px',
                top: arrowTop.toFixed(1) + 'px',
              }}
              onClick={() => setFi(Math.min(count - 1, fi + 1))}
            >
              <span>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M5 2.5L9.5 7L5 11.5" />
                </svg>
              </span>
            </button>
          </>
        ) : null}
      </div>
      {known && count ? (
        <div
          className="mf-home-count"
          data-testid="mf-home-count"
          data-open={open ? '' : undefined}
          aria-live="polite"
          style={{ top: h + 2 + 'px' }}
        >
          {open ? fi + 1 + ' / ' + count : ''}
        </div>
      ) : null}
    </div>
  );
}
