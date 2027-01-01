/*
 * The home's number picture (design "Insighta Home Concept v9" 10a, 2026-12-02): the number of
 * videos the brief was made from, written with small 16:9 cells, one cell per video. The evidence
 * videos of the brief are cells too, coloured; they grow into the videos' thumbnails and back.
 * Pure: the drawing (HomeSourceFigure) gives the letter shapes as a sampler.
 */

/** A cell: x, y, width, height (px, in the picture). */
export type Box = readonly [number, number, number, number];

/** Width : height of a cell (a video frame). */
const CELL_ASPECT = 9 / 16;
/** Cell widths tried between (px). */
const CELL_MIN = 1;
const CELL_MAX = 60;
const SEARCH_STEPS = 28;
/** The gap between cells: this share of the cell width, at least GAP_MIN px. */
const GAP_SHARE = 0.16;
const GAP_MIN = 0.6;
/** Where a cell's neighbours are read to keep the fullest cells (share of a cell). */
const COVER_AT = 0.35;
/** An evidence cell is drawn this many cells larger. */
export const EVIDENCE_GROW = 1;

/** Says how much of the letters cover a point (0..255). */
export type Sampler = (x: number, y: number) => number;

export interface NumberCells {
  /** Every cell, left to right, top to bottom within a column of cells. */
  cells: Box[];
  /** Cell width before the gap. */
  cw: number;
}

const covers = (a: number): boolean => a > 127;

function grid(sample: Sampler, w: number, h: number, cw: number) {
  const ch = cw * CELL_ASPECT;
  const out: Array<{ x: number; y: number; cov: number }> = [];
  for (let x = cw / 2; x < w; x += cw)
    for (let y = ch / 2; y < h; y += ch) {
      if (!covers(sample(x, y))) continue;
      const dx = cw * COVER_AT;
      const dy = ch * COVER_AT;
      out.push({
        x: x - cw / 2,
        y: y - ch / 2,
        cov:
          sample(x, y) +
          sample(x - dx, y) +
          sample(x + dx, y) +
          sample(x, y - dy) +
          sample(x, y + dy),
      });
    }
  return out;
}

/**
 * The letters as exactly `n` cells: the largest cell size that still gives n cells, then the least
 * covered cells dropped until n are left. Fewer when the letters cannot hold n.
 */
export function numberCells(sample: Sampler, w: number, h: number, n: number): NumberCells {
  if (n <= 0) return { cells: [], cw: 0 };
  let lo = CELL_MIN;
  let hi = CELL_MAX;
  for (let k = 0; k < SEARCH_STEPS; k++) {
    const mid = (lo + hi) / 2;
    if (grid(sample, w, h, mid).length >= n) lo = mid;
    else hi = mid;
  }
  let out = grid(sample, w, h, lo);
  if (out.length > n) {
    const drop = new Set(
      out
        .slice()
        .sort((a, b) => a.cov - b.cov)
        .slice(0, out.length - n)
    );
    out = out.filter((o) => !drop.has(o));
  }
  const g = Math.max(GAP_MIN, lo * GAP_SHARE);
  return {
    cells: out.map((o): Box => [o.x + g / 2, o.y + g / 2, lo - g, lo * CELL_ASPECT - g]),
    cw: lo,
  };
}

const key = (x: number, y: number): string => Math.round(x * 4) + '_' + Math.round(y * 4);
/** The neighbours a grown evidence cell covers (it must not stick out of the letters). */
const AROUND = [
  [1, 0],
  [0, 1],
  [1, 1],
  [-1, 0],
  [0, -1],
  [2, 0],
  [0, 2],
  [2, 1],
  [1, 2],
] as const;

/**
 * Which cells are the evidence videos: `count` of them spread evenly through the cells in order
 * (so along the number from left to right), each the nearest one inside the letters, where its
 * larger size stays within them. One cell per video, never the same twice.
 */
export function evidenceCells(nc: NumberCells, count: number): number[] {
  const { cells, cw } = nc;
  if (!cells.length || count <= 0) return [];
  const ch = cw * CELL_ASPECT;
  const have = new Set(cells.map((c) => key(c[0], c[1])));
  const inside = (i: number): boolean => {
    const c = cells[i]!;
    return AROUND.every(([a, b]) => have.has(key(c[0] + a * cw, c[1] + b * ch)));
  };
  const taken = new Set<number>();
  const n = Math.min(count, cells.length);
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const at = Math.floor(((k + 0.5) * cells.length) / n);
    let pick = -1;
    let fallback = -1;
    for (let j = 0; j < cells.length; j++) {
      const i = at + (j % 2 ? -1 : 1) * Math.ceil(j / 2);
      if (i < 0 || i >= cells.length || taken.has(i)) continue;
      if (fallback < 0) fallback = i;
      if (inside(i)) {
        pick = i;
        break;
      }
    }
    const i = pick >= 0 ? pick : fallback;
    if (i < 0) break;
    taken.add(i);
    out.push(i);
  }
  return out;
}

/**
 * The thumbnails' places, as the design draws them (v9 10a: 110 x 52 px, three to a row from the
 * left at x = 22 + col * 118, rows at y = 29 + row * 60 in the 390 px picture). A wider screen
 * keeps the design's 390 px block in the middle.
 */
export const THUMB_COLS = 3;
export const THUMB_W = 110;
export const THUMB_H = 52;
const THUMB_LEFT = 22;
const THUMB_TOP = 29;
const THUMB_STEP_X = 118;
const THUMB_STEP_Y = 60;
const DESIGN_W = 390;

export function thumbBoxes(count: number, w: number): Box[] {
  const offset = Math.max(0, (w - DESIGN_W) / 2);
  return Array.from(
    { length: count },
    (_x, k): Box => [
      offset + THUMB_LEFT + (k % THUMB_COLS) * THUMB_STEP_X,
      THUMB_TOP + Math.floor(k / THUMB_COLS) * THUMB_STEP_Y,
      THUMB_W,
      THUMB_H,
    ]
  );
}

/** From one box to another, u 0..1 (already eased). */
export function between(a: Box, b: Box, u: number): Box {
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
    a[3] + (b[3] - a[3]) * u,
  ];
}

/** Ease in and out (cubic). */
export function easeInOut(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** The number as it is written under the picture's cells: 1,695. */
export function numberText(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

/**
 * How strongly a cell is drawn where it is: clear at the sides (SIDE_CLEAR of the width), full
 * from SIDE_FULL inwards, so the number lies in the ground like a background.
 */
const SIDE_CLEAR = 0.03;
const SIDE_FULL = 0.15;
export function sideFade(cx: number, w: number): number {
  const d = Math.min(cx, w - cx) / w;
  if (d <= SIDE_CLEAR) return 0;
  if (d >= SIDE_FULL) return 1;
  return (d - SIDE_CLEAR) / (SIDE_FULL - SIDE_CLEAR);
}

/*
 * 2026-12-04 version 7 of the picture: the number is a ground of small tiles (the design's
 * makeBase), the brief's videos small coloured tiles on that ground's grid.
 */

/** The ground's tile width: 9 px on the design's 390 px screen, between 7 and 12. */
const TILE_PER_W = 9;
const TILE_MIN = 7;
const TILE_MAX = 12;
export function groundTileW(w: number): number {
  return Math.max(TILE_MIN, Math.min(TILE_MAX, (w / DESIGN_W) * TILE_PER_W));
}

/**
 * An evidence cell moved onto the ground's grid (tiles of width `b` from x = 0, rows from the
 * number's top less one row), one pixel smaller than a tile.
 */
export function onGroundGrid(cell: Box, cw: number, top: number, b: number): Box {
  const bh = b * CELL_ASPECT;
  const cx = cell[0] + cw / 2;
  const cy = cell[1] + (cw * CELL_ASPECT) / 2;
  const y0 = top - bh;
  return [Math.floor(cx / b) * b + 0.5, y0 + Math.floor((cy - y0) / bh) * bh + 0.5, b - 1, bh - 1];
}

/** A repeatable random sequence 0..1 from a seed (the design's rng, mulberry32). */
export function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ground's seed from the number as written (the design's: 31 + a hash of the text). */
export function groundSeed(text: string): number {
  return 31 + [...text].reduce((a, ch) => (a * 7 + ch.charCodeAt(0)) % 9973, 0);
}
