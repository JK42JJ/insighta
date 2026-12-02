import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { youtubeThumb } from '@/features/morning-feed/feed-format';
import {
  between,
  easeInOut,
  EVIDENCE_GROW,
  evidenceCells,
  numberCells,
  numberText,
  sideFade,
  thumbBoxes,
  type Box,
} from '@/features/morning-feed/home-figure-model';
import { secondLabel, type HomeEvidence } from '@/features/morning-feed/home-source-model';
import { youtubeAt } from '@/features/morning-feed/watch-page-model';
import './watch-home.css';

/*
 * The home's number picture (design "Insighta Home Concept v9" 10a, James 2026-12-02; it replaces
 * the turning disc of 2026-12-01). Under the button, the full width of the screen: the number of
 * videos the shown brief was made from, written with small 16:9 cells (one per video), fading out
 * to both sides and downwards like a ground. The brief's evidence videos are coloured cells among
 * them, spread along the number.
 *
 * Motion: when a brief is first shown on this visit the number appears (450 ms), then the other
 * cells fade and the coloured cells grow into the evidence videos' thumbnails (750 ms), stay
 * (1.3 s) and go back into the number (750 ms); then it stands still. A later brief only fades
 * in. A tap on the picture changes between the number and the thumbnails. A thumbnail opens its
 * video on YouTube at the second the brief cites. Reduced motion: drawn at once. A brief without
 * the number (the server gives none) shows nothing here: the design has no other screen for it
 * (James 2026-12-02; a thumbnails-only stand-in was shipped for a few hours and taken out).
 * Colours are the home's tokens (watch-home.css), read from the element.
 */

/** The picture's height (design); its width is the screen's. */
export const FIGURE_H = 170;
/** Below this height there is no room for the picture. */
export const FIGURE_MIN_H = 150;
/** The number's place: margins (px) and where its foot is. */
const SIDE_PAD = 20;
const TOP_PAD = 44;
const FOOT_UP = 38;
/** A short number is not drawn larger than a four-digit one by more than this per digit missing. */
const SHORT_GROWTH = 0.07;
const FONT_WEIGHT = 700;
const FONT_TRY_PX = 150;
const FONT_WAIT_MS = 1500;
/** The design starts the picture this long after the screen opened (componentDidMount 350 ms). */
const START_MS = 350;
const INTRO_MS = 450;
const HOLD_BEFORE_MS = 450;
const MORPH_MS = 750;
const HOLD_MS = 1300;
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
const RADIUS_GROW = 3.5;

export interface HomeSourceFigureProps {
  /** Names the brief (field and date). */
  briefKey: string;
  /** Videos the brief was made from (the server's count); absent = not known. */
  seen?: number;
  evidence: HomeEvidence[];
  /** The home is not drawn yet (its fonts): the picture waits with it. */
  hidden?: boolean;
  /** A thumbnail was opened (its video on YouTube). */
  onOpenVideo?: (videoId: string) => void;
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

function reducedMotion(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

interface Figure {
  /** The number's cells other than the evidence ones. */
  ground: Box[];
  /** Evidence cells in the number (grown) and as thumbnails. */
  ev: Array<{ cell: Box; thumb: Box }>;
  top: number;
  foot: number;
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
  const thumbs = thumbBoxes(evIdx.length, w);
  const isEv = new Set(evIdx);
  const grow = nc.cw * EVIDENCE_GROW;
  return {
    ground: nc.cells.filter((_c, i) => !isEv.has(i)),
    ev: evIdx.map((i, k) => {
      const b = nc.cells[i]!;
      return {
        cell: [b[0], b[1], b[2] + grow, b[3] + grow * (9 / 16)] as Box,
        thumb: thumbs[k]!,
      };
    }),
    top,
    foot,
  };
}

/** What is drawn: from state a to state b (0 = the number, 1 = the thumbnails), u 0..1. */
interface Shot {
  a: 0 | 1;
  b: 0 | 1;
  u: number;
  /** The appearing of the number (alpha 0..1); 1 = not appearing. */
  intro: number;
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
  const ease = easeInOut(s.u);
  const easeOutCubic = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  // the ground cells: all there in the number, none with the thumbnails
  const groundAlpha =
    s.a === s.b
      ? s.a === 0
        ? 1
        : 0
      : s.b === 1
        ? 1 - easeOutCubic(s.u * 1.8)
        : easeOutCubic((s.u - 0.35) / 0.65);
  const g = groundAlpha * s.intro;
  if (g > 0) {
    const span = Math.max(1, f.foot - f.top);
    for (const b of f.ground) {
      const cx = b[0] + b[2] / 2;
      const t = Math.min(1, Math.max(0, (b[1] - f.top) / span));
      const side = sideFade(cx, w);
      if (side <= 0) continue;
      // full in the upper half of the letters, down to FOOT_ALPHA at the foot
      const down = 1 - (1 - FOOT_ALPHA) * Math.max(0, (t - 0.5) / 0.5);
      c.fillStyle = mixed(tones.cellTop, tones.cellFoot, t);
      c.globalAlpha = g * side * down;
      c.fillRect(b[0], b[1], b[2], b[3]);
      // the reflection under the foot
      const ry = 2 * f.foot + 4 - b[1] - b[3];
      const r = REFLECT_ALPHA * (1 - (ry - f.foot - 2) / REFLECT_PX);
      if (r > 0 && ry < h) {
        c.globalAlpha = g * side * FOOT_ALPHA * Math.min(REFLECT_ALPHA, r);
        c.fillRect(b[0], ry, b[2], b[3]);
      }
    }
  }
  // the evidence cells, between their place in the number and their thumbnail
  for (const e of f.ev) {
    const from = s.a === 0 ? e.cell : e.thumb;
    const to = s.b === 0 ? e.cell : e.thumb;
    const [x, y, bw, bh] = between(from, to, ease);
    const k = Math.min(1, bw / GROWN_W);
    const side = sideFade(x + bw / 2, w);
    const al = s.intro * (side + (1 - side) * k);
    if (al <= 0) continue;
    const cx = x + bw / 2;
    const cy = y + bh / 2;
    if (k < 1) {
      const glow = c.createRadialGradient(cx, cy, 0, cx, cy, bw * GLOW_REACH);
      glow.addColorStop(0, withAlpha(tones.evTo, GLOW_ALPHA));
      glow.addColorStop(1, withAlpha(tones.evTo, 0));
      c.globalAlpha = al * (1 - k);
      c.fillStyle = glow;
      c.fillRect(cx - bw * 2, cy - bw * 2, bw * 4, bw * 4);
    }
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
  const [size, setSize] = useState<{ w: number; room: number } | null>(null);
  /** 0 = the number, 1 = the thumbnails. */
  const [stage, setStage] = useState<0 | 1>(0);
  const figures = useRef(new Map<string, Figure | null>());
  const seq = useRef(0);
  const raf = useRef(0);
  const timers = useRef<number[]>([]);
  const played = useRef(false);
  const shown = useRef<0 | 1>(0);
  const fig = useRef<Figure | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      setSize((was) =>
        was && was.w === Math.round(r.width) && was.room === Math.round(r.height)
          ? was
          : { w: Math.round(r.width), room: Math.round(r.height) }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const roomy = !!size && size.room >= FIGURE_MIN_H;
  const known = p.seen != null && p.seen > 0;
  const count = p.evidence.length;
  const w = size?.w ?? 0;

  const stop = (): void => {
    seq.current += 1;
    cancelAnimationFrame(raf.current);
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  // one brief: lay it out, then the motion (or its end at once)
  useEffect(() => {
    stop();
    shown.current = 0;
    setStage(0);
    const cv = canvas.current;
    if (!known || !roomy || p.hidden || !cv || !box.current) return undefined;
    const id = seq.current;
    const host = box.current;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(FIGURE_H * dpr);
    const c = cv.getContext('2d');
    if (!c) return undefined;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tones = tonesOf(host);
    const draw = (s: Shot): void => {
      if (fig.current) paint(c, fig.current, w, FIGURE_H, tones, s);
    };
    const run = (a: 0 | 1, b: 0 | 1, ms: number, intro: boolean, done?: () => void): void => {
      const t0 = performance.now();
      const step = (now: number): void => {
        if (seq.current !== id) return;
        const u = Math.min(1, (now - t0) / ms);
        draw({ a, b, u: intro ? 1 : u, intro: intro ? u : 1 });
        if (u < 1) raf.current = requestAnimationFrame(step);
        else done?.();
      };
      raf.current = requestAnimationFrame(step);
    };
    const wait = (ms: number, fn: () => void): void => {
      timers.current.push(
        window.setTimeout(() => {
          if (seq.current === id) fn();
        }, ms)
      );
    };
    const go = (): void => {
      if (seq.current !== id) return;
      const k = p.briefKey + '|' + p.seen + '|' + count + '|' + w;
      if (!figures.current.has(k))
        figures.current.set(k, figureOf(host, p.seen!, count, w, FIGURE_H));
      fig.current = figures.current.get(k) ?? null;
      if (reducedMotion()) {
        draw({ a: 0, b: 0, u: 1, intro: 1 });
        return;
      }
      const full = !played.current && count > 0;
      played.current = true;
      run(0, 0, INTRO_MS, true, () => {
        if (!full) return;
        wait(HOLD_BEFORE_MS, () => {
          shown.current = 1;
          setStage(1);
          run(0, 1, MORPH_MS, false, () =>
            wait(HOLD_MS, () => {
              shown.current = 0;
              setStage(0);
              run(1, 0, MORPH_MS, false);
            })
          );
        });
      });
    };
    const font = fontOf(host, 100);
    const loaded = document.fonts?.load ? document.fonts.load(font, '0123456789,') : null;
    const start = (): void => wait(played.current ? 0 : START_MS, go);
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
      const k = p.briefKey + '|' + p.seen + '|' + count + '|' + w;
      figures.current.set(k, figureOf(host, p.seen!, count, w, FIGURE_H));
      fig.current = figures.current.get(k) ?? null;
      // a running motion draws its next frame from the new layout over this one
      draw({ a: shown.current, b: shown.current, u: 1, intro: 1 });
    };
    document.fonts?.addEventListener?.('loadingdone', relayout);
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', relayout);
      stop();
    };
    // the brief, its numbers and the room; the callbacks are read when called
  }, [p.briefKey, p.seen, count, w, roomy, p.hidden, known]);

  /** A tap on the picture: the number <-> the thumbnails. */
  const flip = (): void => {
    if (!known || !fig.current || !count) return;
    const cv = canvas.current;
    const c = cv?.getContext('2d');
    if (!c || !box.current) return;
    stop();
    const id = seq.current;
    const a = shown.current;
    const b: 0 | 1 = a === 0 ? 1 : 0;
    shown.current = b;
    setStage(b);
    const tones = tonesOf(box.current);
    const f = fig.current;
    if (reducedMotion()) {
      paint(c, f, w, FIGURE_H, tones, { a: b, b, u: 1, intro: 1 });
      return;
    }
    const t0 = performance.now();
    const step = (now: number): void => {
      if (seq.current !== id) return;
      const u = Math.min(1, (now - t0) / MORPH_MS);
      paint(c, f, w, FIGURE_H, tones, { a, b, u, intro: 1 });
      if (u < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };

  const thumbs = size && count && known ? thumbBoxes(count, w) : [];
  const show = roomy && !p.hidden && known;

  return (
    <div
      ref={box}
      className="mf-home-fig"
      data-testid="mf-home-fig"
      data-stage={stage}
      data-known={known ? '' : undefined}
      aria-hidden={show ? undefined : true}
    >
      <div className="mf-home-fig-layer" style={{ visibility: show ? 'visible' : 'hidden' }}>
        {known ? (
          <canvas
            ref={canvas}
            className="mf-home-fig-canvas"
            data-testid="mf-home-fig-canvas"
            role="button"
            aria-label={numberText(p.seen!) + '편'}
            onClick={flip}
          />
        ) : null}
        {p.evidence.map((v, k) => {
          const b = thumbs[k];
          if (!b) return null;
          const thumb = youtubeThumb(v.videoId);
          const cap = v.channel + (v.t != null ? ' · ' + secondLabel(v.t) : '');
          return (
            <a
              key={v.videoId}
              className="mf-home-fig-thumb"
              data-testid="mf-home-fig-thumb"
              href={youtubeAt(v.videoId, v.t)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={v.title}
              tabIndex={stage === 1 ? 0 : -1}
              style={{
                left: b[0] + 'px',
                top: b[1] + 'px',
                width: b[2] + 'px',
                height: b[3] + 'px',
                transitionDelay: stage === 1 && known ? 400 + k * 30 + 'ms' : '0ms',
              }}
              onClick={() => p.onOpenVideo?.(v.videoId)}
            >
              {thumb ? <img src={thumb} alt="" draggable={false} /> : null}
              <span className="mf-home-fig-cap">{cap}</span>
            </a>
          );
        })}
      </div>
    </div>
  );
}
