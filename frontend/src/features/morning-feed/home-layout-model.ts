/*
 * The home's layout by screen size (design "Insighta Home Concept v9", 2026-12-03 version, its
 * dim()), pure and unit tested. The design is drawn for a 390 x 844 phone with a 51 px status bar
 * and a 46 px home bar; a shorter screen shrinks the headline (at most 20 %), the button row, the
 * chips and the gaps together, and below a point the chips fold into one row. The number picture
 * takes the height that is left, between FIG_MIN and FIG_MAX.
 */

/** The design's screen and its top and bottom padding. */
const DESIGN_W = 390;
const DESIGN_H = 844;
const DESIGN_TOP = 51;
const DESIGN_BOTTOM = 46;
/** The design's screen widths and heights are taken between these. */
const W_MIN = 340;
const W_MAX = 440;
const H_MIN = 640;
const H_MAX = 960;
/** Over this much less height than the design's, everything has shrunk as far as it goes. */
const SHRINK_SPAN = 204;
/** The head (logo and account) and the domain row. */
const HEAD_H = 44;
const META_H = 44;
const META_GAP = 6;
/** Four lines of the 34 px tier at line height 1.24 keep their place. */
const BLOCK_LINES = 4;
const BLOCK_LINE_PX = 34;
const LINE_HEIGHT = 1.24;
/** The thumbnail row under the picture (44 + 2). */
const STRIP_H = 46;
/** Below this the picture would be too low with two chip rows: the chips fold into one. */
const FIG_FOLD = 130;
const FIG_MIN = 100;
const FIG_MAX = 182;

export interface HomeDims {
  /** Headline scale against the design's size (0.87..1.1, less on a short screen). */
  fsS: number;
  /** The domain row and the headline keep at least this height. */
  blockH: number;
  ctaH: number;
  ctaM: number;
  chipH: number;
  gapT: number;
  chipRows: 1 | 2;
  /** The number picture's height. */
  figH: number;
}

const clamp = (a: number, x: number, b: number): number => Math.max(a, Math.min(b, x));

/**
 * The layout for the app's own screen: `width` x `vh` with its safe areas, read as the design's
 * screen (status bar and home bar in place of the app's own top and bottom padding).
 */
export function homeDims(
  width: number,
  vh: number,
  pad: { top: number; bottom: number }
): HomeDims {
  const W = clamp(W_MIN, Math.round(width) || DESIGN_W, W_MAX);
  const H = clamp(
    H_MIN,
    Math.round(vh - pad.top - pad.bottom + DESIGN_TOP + DESIGN_BOTTOM) || DESIGN_H,
    H_MAX
  );
  const t = clamp(0, (DESIGN_H - H) / SHRINK_SPAN, 1);
  const fsS = clamp(0.87, W / DESIGN_W, 1.1) * (1 - 0.2 * t);
  const blockH = Math.ceil(META_H + META_GAP + 1 + BLOCK_LINES * BLOCK_LINE_PX * fsS * LINE_HEIGHT);
  const ctaH = Math.round(64 - 12 * t);
  const ctaM = Math.round(20 - 8 * t);
  const chipH = Math.round(44 - 4 * t);
  const gapT = Math.round(10 - 6 * t);
  const spare = 46 - 26 * t;
  const base = DESIGN_TOP + HEAD_H + gapT + blockH + ctaM + ctaH + STRIP_H + DESIGN_BOTTOM;
  let chipRows: 1 | 2 = 2;
  let fig = H - base - 2 * chipH - spare;
  if (fig < FIG_FOLD) {
    chipRows = 1;
    fig = H - base - chipH - spare;
  }
  const figH = Math.round(clamp(FIG_MIN, fig, (FIG_MAX * W) / DESIGN_W));
  return { fsS, blockH, ctaH, ctaM, chipH, gapT, chipRows, figH };
}

/** The design's headline sizes by length (non-space characters), before the scale. */
export function homeHeadlinePx(text: string, fsS: number): number {
  const n = text.replace(/\s/g, '').length;
  const px = n <= 24 ? 37 : n <= 36 ? 34 : 27;
  return Math.round(px * fsS * 10) / 10;
}

/** The thumbnail row (design: one row; from 6 videos, 4 at a time with arrows at both ends). */
export const STRIP_PAGE = 4;
const STRIP_GAP = 6;
const STRIP_ONE_MAX = 5;
/** Without arrows a thumbnail is at most this wide on the design's screen. */
const STRIP_THUMB_MAX = 64;
/** The two arrows and their room. */
const STRIP_ARROWS = 72;

export interface StripLayout {
  paged: boolean;
  /** Thumbnail width (16:9). */
  w: number;
  /** From one thumbnail to the next. */
  step: number;
  pages: number;
  /** The visible part's width when paged. */
  view: number;
}

/** `n` thumbnails in a row on a screen `width` wide (22 px margins). */
export function stripLayout(n: number, width: number): StripLayout {
  const W = clamp(W_MIN, Math.round(width) || DESIGN_W, W_MAX);
  const cw = W - 44;
  const paged = n > STRIP_ONE_MAX;
  const view = cw - STRIP_ARROWS;
  const w = paged
    ? (view - (STRIP_PAGE - 1) * STRIP_GAP) / STRIP_PAGE
    : Math.min((STRIP_THUMB_MAX * W) / DESIGN_W, (cw - (n - 1) * STRIP_GAP) / Math.max(1, n));
  return {
    paged,
    w,
    step: w + STRIP_GAP,
    pages: paged ? Math.ceil(n / STRIP_PAGE) : 1,
    view,
  };
}

/** How far the row is moved for page `pg` (the last page ends with the last thumbnail). */
export function stripOffset(s: StripLayout, n: number, pg: number): number {
  if (!s.paged) return 0;
  return -Math.min(pg * STRIP_PAGE * s.step, n * s.step - STRIP_PAGE * s.step);
}

/** With one chip row: which half shows first (the chosen domain's). */
export function chipHalf(index: number): 0 | 1 {
  return index < 4 ? 0 : 1;
}
