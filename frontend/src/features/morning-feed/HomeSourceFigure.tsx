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
  evidenceCells,
  groundSeed,
  groundTileW,
  numberCells,
  numberText,
  onGroundGrid,
  seededRandom,
  type Box,
} from '@/features/morning-feed/home-figure-model';
import { secondLabel, type HomeEvidence } from '@/features/morning-feed/home-source-model';
import './watch-home.css';

/*
 * The home's number picture (design "Insighta Home Concept v9" 10a, 2026-12-04 version 7). Under
 * the button row, the full width of the screen: the number of videos the shown brief was made
 * from, laid as a ground of small tiles in a few inks (scattered a little, some loose at the
 * edges, a soft shadow under the foot), fading to both sides and towards the foot; the brief's
 * videos are small blue tiles on that ground, spread along the number.
 * A tap on the number or a swipe to the left opens the videos one at a time, large (a tap on the
 * large picture opens the brief at the first line that cites it, James 2026-12-03); swipes move
 * between them; before the first it closes, past the last it gives a small bounce. While it is
 * open the domains under it fade (the parent, `onOpen`).
 *
 * Motion: the number fades in (450 ms). Reduced motion: drawn at once. A brief without the
 * number (the server gives none) shows nothing here (James 2026-12-02).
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
/** The large picture: on the design's 390 px screen at most this high, this far under the top. */
const HERO_MAX_H = 144;
const HERO_TOP = 4;
/** Room the caption under the large picture needs; the count row sits this far under it. */
const HERO_CAPTION_ROOM = 26;
const COUNT_UNDER_HERO = 25;
/** A swipe to the left brings the large picture in from this share of the width to the right. */
const HERO_SLIDE_FROM = 0.6;
/** Past the last video: the large picture gives this much (px) and comes back (ms). */
const BOUNCE_PX = 14;
const BOUNCE_MS = 280;
/** A sideways move this long (px) is a swipe; the click that ends it is dropped this long (ms). */
const SWIPE_PX = 28;
const SWIPE_CLICK_MS = 350;

/* The ground (design makeBase): tiles where the blurred letters cover, rows from this many tiles
   above the number to two under its foot */
const GROUND_ROWS_ABOVE = 6;
const GROUND_ROWS_BELOW = 2;
/** The letters blurred this much (px) say where tiles go and how strong. */
const COVER_BLUR = 9;
const COVER_MIN = 0.06;
/** Tiles at the letters' edge (cover between these) may come loose, one in this many. */
const LOOSE_FROM = 0.02;
const LOOSE_TO = 0.42;
const LOOSE_SHARE = 0.15;
/** A tile: drawn this strong (base + random share), stronger towards the foot. */
const TILE_ALPHA = 0.13;
const TILE_ALPHA_RAND = 0.27;
const TILE_JITTER = 0.2;
const TILE_TURN = 0.07;
const TILE_EDGE_ALPHA = 0.4;
const TILE_EDGE_W = 0.5;
/** Small holes over the ground: this many per px², each this strong. */
const SPECKS_PER_PX = 0.03;
/** The letters' outline the ground is cut to: blurred this much (px). */
const CUT_BLUR = 2.8;
/** Towards the foot the ground fades to this. */
const FOOT_ALPHA = 0.62;
/** The shadow under the foot. */
const SHADOW_BLUR = 7;
const SHADOW_DROP = 8;
const SHADOW_ALPHA = 0.45;
/** Draws far off the canvas so only the shadow (offset back) lands: the blur trick. */
const OFF = 2000;
/** An evidence tile's glow, around it (share of its width). */
const GLOW_REACH = 1.9;
const GLOW_ALPHA = 0.24;
/** Evidence tiles grow round and solid towards this width. */
const GROWN_W = 40;
const RADIUS_MIN = 1.5;
const RADIUS_GROW = 8.5;
const EV_EDGE_ALPHA = 0.5;

export interface HomeSourceFigureProps {
  /** Names the brief (field and date). */
  briefKey: string;
  /** Videos the brief was made from (the server's count); absent = not known. */
  seen?: number;
  evidence: HomeEvidence[];
  /** The home is not drawn yet (its fonts): the picture waits with it. */
  hidden?: boolean;
  /** The picture's height (home-layout-model). */
  height?: number;
  /** The large picture: its height and how far it rises above the picture (home-layout-model). */
  heroH?: number;
  heroUp?: number;
  /** The large picture was tapped: that video's line in the brief. */
  onPick?: (v: HomeEvidence) => void;
  /** The large picture opened or closed. */
  onOpen?: (open: boolean) => void;
}

interface Tones {
  inks: string[];
  inkEdge: string;
  shadow: string;
  evFrom: string;
  evTo: string;
  evGlow: string;
  evEdge: string;
}

function tonesOf(el: Element): Tones {
  const css = getComputedStyle(el);
  const v = (name: string): string => css.getPropertyValue(name).trim();
  return {
    inks: [v('--h-fig-ink-1'), v('--h-fig-ink-2'), v('--h-fig-ink-3'), v('--h-fig-ink-4')],
    inkEdge: v('--h-fig-ink-edge'),
    shadow: v('--h-fig-shadow'),
    evFrom: v('--h-fig-ev-light'),
    evTo: v('--h-fig-ev-dark'),
    evGlow: v('--h-dot-dark'),
    evEdge: v('--h-fig-ev-edge'),
  };
}

/** '#rrggbb' with an alpha; anything else as it is. */
function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return 'rgba(' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(',') + ',' + alpha + ')';
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3);

/**
 * The number while the large picture opens (to 1) or closes (to 0), u 0..1 (design figTap, 420 ms):
 * the ground goes first and the coloured tiles last; back, the coloured ones come first.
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
  /** The brief's videos, tiles on the ground's grid. */
  ev: Box[];
  font: string;
  text: string;
  /** Where the text is written (x, foot), its top and the part under the foot. */
  tx: number;
  top: number;
  foot: number;
  desc: number;
  /** The ground's tile width. */
  tile: number;
  /** The ground, drawn once (device pixels). */
  ground: HTMLCanvasElement | null;
}

function fontOf(el: Element, px: number): string {
  return FONT_WEIGHT + ' ' + px + 'px ' + getComputedStyle(el).fontFamily;
}

/** The number laid out in a w x h picture: its place, and its evidence tiles. */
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
  const font = fontOf(el, px);
  c.font = font;
  const m = c.measureText(str);
  const foot = h - FOOT_UP;
  const left =
    (w - m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2 + m.actualBoundingBoxLeft;
  c.fillText(str, left, foot);
  const top = foot - m.actualBoundingBoxAscent;
  const data = c.getImageData(0, 0, w, h).data;
  const sample = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : data[((y | 0) * w + (x | 0)) * 4 + 3]!;
  // the videos' places: among one cell per video seen, spread along the number, then on the grid
  const nc = numberCells(sample, w, h, n);
  const tile = groundTileW(w);
  return {
    ev: evidenceCells(nc, evidence).map((i) => onGroundGrid(nc.cells[i]!, nc.cw, top, tile)),
    font,
    text: str,
    tx: left,
    top,
    foot,
    desc: m.actualBoundingBoxDescent || 0,
    tile,
    ground: null,
  };
}

function layer(
  w: number,
  h: number,
  scale: number,
  read = false
): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const b = document.createElement('canvas');
  b.width = Math.round(w * scale);
  b.height = Math.round(h * scale);
  const c = b.getContext('2d', read ? { willReadFrequently: true } : undefined);
  if (!c) return null;
  c.scale(scale, scale);
  return [b, c];
}

/** The ground of tiles (design makeBase, 2026-12-04 version 7). */
function groundOf(
  f: Figure,
  w: number,
  h: number,
  dpr: number,
  tones: Tones
): HTMLCanvasElement | null {
  const base = layer(w, h, dpr);
  const cover = layer(w, h, 1, true);
  const cut = layer(w, h, dpr);
  const shade = layer(w, h, dpr);
  if (!base || !cover || !cut || !shade) return null;
  const [b, c] = base;
  const r = seededRandom(groundSeed(f.text));
  const cw = f.tile;
  const ch = (cw * 9) / 16;
  const gh = f.foot - f.top;
  const y0 = f.top - ch * GROUND_ROWS_ABOVE;
  const y1 = Math.min(h, f.foot + f.desc + ch * GROUND_ROWS_BELOW);
  const inks = tones.inks;
  // how much the blurred letters cover a point (0..1)
  const [fb, fc] = cover;
  fc.font = f.font;
  fc.fillStyle = '#000';
  fc.shadowColor = '#000';
  fc.shadowOffsetX = OFF;
  fc.shadowBlur = COVER_BLUR;
  fc.fillText(f.text, f.tx - OFF, f.foot);
  const fw = fb.width;
  const fh = fb.height;
  const fd = fc.getImageData(0, 0, fw, fh).data;
  const cov = (x: number, y: number): number => {
    x = Math.round(x);
    y = Math.round(y);
    return x < 0 || y < 0 || x >= fw || y >= fh ? 0 : fd[(y * fw + x) * 4 + 3]! / 255;
  };
  const put = (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    tw: number,
    th: number,
    rot: number,
    a: number,
    ink: string
  ): void => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.globalAlpha = a;
    g.fillStyle = ink;
    g.fillRect(-tw / 2, -th / 2, tw, th);
    g.globalAlpha = a * TILE_EDGE_ALPHA;
    g.strokeStyle = tones.inkEdge;
    g.lineWidth = TILE_EDGE_W;
    g.strokeRect(-tw / 2 + 0.25, -th / 2 + 0.25, tw - 0.5, th - 0.5);
    g.restore();
  };
  const loose: Array<[number, number, number, number[], string]> = [];
  for (let y = y0; y < y1; y += ch)
    for (let x = 0; x < w; x += cw) {
      const cx = x + cw / 2;
      const cy = y + ch / 2;
      const k = cov(cx, cy);
      const q = [r(), r(), r(), r(), r(), r(), r(), r()];
      const ink = inks[(q[6]! * q[7]! * inks.length) | 0]!;
      if (k > COVER_MIN)
        put(
          c,
          cx + (q[3]! - 0.5) * cw * TILE_JITTER,
          cy + (q[4]! - 0.5) * ch * TILE_JITTER,
          cw * (0.9 + q[1]! * 0.3),
          ch * (0.9 + q[2]! * 0.3),
          (q[5]! - 0.5) * TILE_TURN,
          (TILE_ALPHA + TILE_ALPHA_RAND * q[0]!) *
            (0.8 + 0.35 * clamp01((cy - f.top) / gh)) *
            (0.45 + 0.55 * clamp01(k * 1.25)),
          ink
        );
      if (k > LOOSE_FROM && k < LOOSE_TO && q[0]! < LOOSE_SHARE)
        loose.push([cx, cy, k / LOOSE_TO, q, ink]);
    }
  // small holes
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000';
  for (let k = 0, n = w * (y1 - y0) * SPECKS_PER_PX; k < n; k++) {
    c.globalAlpha = 0.05 + 0.16 * r();
    const q = 0.4 + r() * 0.8;
    c.fillRect(r() * w, y0 + r() * (y1 - y0), q, q);
  }
  // cut to the letters (softly)
  const [mb, m] = cut;
  m.font = f.font;
  m.fillStyle = '#000';
  m.shadowColor = '#000';
  m.shadowOffsetX = OFF * dpr;
  m.shadowBlur = CUT_BLUR * dpr;
  m.fillText(f.text, f.tx - OFF, f.foot);
  m.fillText(f.text, f.tx - OFF, f.foot);
  c.globalCompositeOperation = 'destination-in';
  c.globalAlpha = 1;
  c.drawImage(mb, 0, 0, w, h);
  // the loose tiles, pushed out of the letters
  c.globalCompositeOperation = 'source-over';
  for (const [cx, cy, t, q, ink] of loose) {
    const gx = cov(cx - 4, cy) - cov(cx + 4, cy);
    const gy = cov(cx, cy - 4) - cov(cx, cy + 4) - 0.05;
    const gl = Math.hypot(gx, gy) || 1;
    const d = (1 - t) * (5 + 15 * q[1]!);
    put(
      c,
      cx + (gx / gl) * d + (q[3]! - 0.5) * 4,
      cy + (gy / gl) * d + (q[4]! - 0.5) * 3,
      cw * (0.4 + 0.5 * t),
      ch * (0.4 + 0.5 * t),
      (q[5]! - 0.5) * (1 - t) * 1.1,
      (0.05 + 0.13 * q[2]!) * (0.45 + 0.55 * t),
      ink
    );
  }
  // fading to the sides and towards the foot
  c.globalCompositeOperation = 'destination-in';
  c.globalAlpha = 1;
  const hz = c.createLinearGradient(0, 0, w, 0);
  hz.addColorStop(0.03, 'rgba(0,0,0,0)');
  hz.addColorStop(0.15, 'rgba(0,0,0,1)');
  hz.addColorStop(0.85, 'rgba(0,0,0,1)');
  hz.addColorStop(0.97, 'rgba(0,0,0,0)');
  c.fillStyle = hz;
  c.fillRect(0, 0, w, h);
  const tb = Math.min(0.99, gh / (h - f.top));
  const vt = c.createLinearGradient(0, f.top, 0, h);
  vt.addColorStop(0, 'rgba(0,0,0,1)');
  vt.addColorStop(0.5 * tb, 'rgba(0,0,0,1)');
  vt.addColorStop(tb, 'rgba(0,0,0,' + FOOT_ALPHA + ')');
  vt.addColorStop(1, 'rgba(0,0,0,' + FOOT_ALPHA + ')');
  c.fillStyle = vt;
  c.fillRect(0, Math.max(0, f.top), w, h);
  // a soft shadow under the foot
  const [sb, g] = shade;
  g.shadowColor = tones.shadow;
  g.shadowBlur = SHADOW_BLUR * dpr;
  g.shadowOffsetX = OFF * dpr;
  g.shadowOffsetY = SHADOW_DROP * dpr;
  g.globalAlpha = SHADOW_ALPHA;
  g.drawImage(b, -OFF, 0, w, h);
  g.shadowColor = 'transparent';
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in';
  const sg = g.createLinearGradient(0, f.foot - 10, 0, f.foot + 34);
  sg.addColorStop(0, 'rgba(0,0,0,0)');
  sg.addColorStop(0.3, 'rgba(0,0,0,1)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = sg;
  g.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'destination-over';
  c.drawImage(sb, 0, 0, w, h);
  c.globalCompositeOperation = 'source-over';
  return b;
}

/** How strongly the ground and the coloured tiles are drawn (0..1 each). */
interface Shot {
  ground: number;
  ev: number;
}

function paint(
  c: CanvasRenderingContext2D,
  f: Figure,
  w: number,
  h: number,
  dpr: number,
  tones: Tones,
  s: Shot
): void {
  c.clearRect(0, 0, w, h);
  if (s.ground > 0) {
    if (!f.ground) f.ground = groundOf(f, w, h, dpr, tones);
    if (f.ground) {
      c.globalAlpha = s.ground;
      c.drawImage(f.ground, 0, 0, w, h);
    }
  }
  // the brief's videos: blue tiles on the ground, paler to the sides and towards the foot
  const gh = f.foot - f.top;
  for (const [x, y, bw, bh] of f.ev) {
    const k = Math.min(1, bw / GROWN_W);
    const fx = Math.max(0, Math.min(1, (Math.min(x, w - x - bw) - 12) / 46));
    const fy = 1 - 0.45 * clamp01((y - f.top - gh * 0.5) / (gh * 0.5));
    const al = s.ev * (fx * fy + (1 - fx * fy) * k);
    if (al <= 0) continue;
    const cx = x + bw / 2;
    const cy = y + bh / 2;
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, bw * GLOW_REACH);
    glow.addColorStop(0, withAlpha(tones.evGlow, GLOW_ALPHA));
    glow.addColorStop(1, withAlpha(tones.evGlow, 0));
    c.globalAlpha = al * (1 - k);
    c.fillStyle = glow;
    c.fillRect(cx - bw * 2, cy - bw * 2, bw * 4, bw * 4);
    const fill = c.createLinearGradient(x, y, x + bw, y + bh);
    fill.addColorStop(0, tones.evFrom);
    fill.addColorStop(1, tones.evTo);
    c.globalAlpha = al;
    c.fillStyle = fill;
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, bw, bh, RADIUS_MIN + RADIUS_GROW * k);
    else c.rect(x, y, bw, bh);
    c.fill();
    c.globalAlpha = al * (1 - k) * EV_EDGE_ALPHA;
    c.strokeStyle = tones.evEdge;
    c.lineWidth = 0.5;
    c.strokeRect(x + 0.25, y + 0.25, bw - 0.5, bh - 0.5);
  }
  c.globalAlpha = 1;
}

/**
 * @deprecated Design v12 (2026-12-05) replaced the number picture with the evidence thumbnails
 * (HomeThumbs); kept, unused by the home, until the design settles.
 */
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
  const onOpen = p.onOpen;
  useEffect(() => onOpen?.(open), [open, onOpen]);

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
      if (fig.current) paint(c, fig.current, w, h, dpr, tones, { ground: intro, ev: intro });
    };
    drawRef.current = (shot: Shot): void => {
      if (fig.current) paint(c, fig.current, w, h, dpr, tones, shot);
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
  const up = p.heroUp ?? 0;
  const heroH = Math.max(
    0,
    p.heroH ?? Math.min((HERO_MAX_H * W) / FIGURE_W_DEFAULT, h - HERO_CAPTION_ROOM)
  );
  const heroW = (heroH * 16) / 9;
  const heroTop = HERO_TOP - up;
  /** The count row goes down with a large picture that reaches past the picture. */
  const countDown = Math.max(0, heroH + COUNT_UNDER_HERO - up - h);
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
  /** Past the last video: a small give and back (design version 7). */
  const bounce = (): void => {
    const el = hero.current;
    if (!el || typeof el.animate !== 'function' || reducedMotion()) return;
    el.animate([{ translate: '0px' }, { translate: -BOUNCE_PX + 'px' }, { translate: '0px' }], {
      duration: BOUNCE_MS,
      easing: 'ease-out',
    });
  };
  // a sideways swipe on the picture (design v9 2026-12-04 version 7, fgUp): closed, left opens
  // the first video (right does nothing); open, the next / previous video, past the last a
  // bounce and before the first it closes. Without the number or videos, nothing.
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
    if (!known || !count) return;
    if (!open) {
      if (d < 0) openAt(0, true);
      return;
    }
    if (d < 0) {
      if (fi < count - 1) setFi(fi + 1);
      else bounce();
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
                top: heroTop + 'px',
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
                top: (heroH + HERO_TOP + 7 - up).toFixed(1) + 'px',
                width: heroW.toFixed(1) + 'px',
              }}
            >
              {caption}
            </div>
          </>
        ) : null}
      </div>
      {known && count ? (
        <div
          className="mf-home-count"
          data-testid="mf-home-count"
          data-open={open ? '' : undefined}
          aria-live="polite"
          style={{ top: h + 2 + 'px', transform: 'translateY(' + countDown.toFixed(1) + 'px)' }}
        >
          {open ? fi + 1 + ' / ' + count : ''}
        </div>
      ) : null}
    </div>
  );
}
