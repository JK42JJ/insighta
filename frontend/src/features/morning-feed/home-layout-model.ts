/*
 * The home's layout by screen size (design "Insighta Home Concept v9", 2026-12-03 version, its
 * dim()), pure and unit tested. The design is drawn for a 390 x 844 phone with a 51 px status bar
 * and a 46 px home bar; a shorter screen shrinks the headline (at most 20 %), the button row, the
 * chips and the gaps together, and below a point the chips fold into one row. The number picture
 * takes the height that is left, between FIG_MIN and FIG_MAX. 2026-12-04 version 7: a larger gap
 * under the head, and the large picture (a video of the brief) as large as the room left by the
 * picture, its row and the chips (they fade while it is open) allows.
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
/** The row under the picture (the design keeps 44 + 2 for it). */
const STRIP_H = 46;
/** Below this the picture would be too low with two chip rows: the chips fold into one. */
const FIG_FOLD = 130;
const FIG_MIN = 100;
const FIG_MAX = 182;
/** The large picture: the column's width at most (16:9), less its caption room and a margin. */
const COL_SIDE = 44;
const HERO_CAPTION_ROOM = 26;
const HERO_CHIP_MARGIN = 8;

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
  /** Half the height the picture could not take: the large picture rises this much. */
  up: number;
  /** The large picture's height (16:9). */
  heroH: number;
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
  const gapT = Math.round(22 - 16 * t);
  const spare = 46 - 26 * t;
  const base = DESIGN_TOP + HEAD_H + gapT + blockH + ctaM + ctaH + STRIP_H + DESIGN_BOTTOM;
  let chipRows: 1 | 2 = 2;
  let fig = H - base - 2 * chipH - spare;
  if (fig < FIG_FOLD) {
    chipRows = 1;
    fig = H - base - chipH - spare;
  }
  const figH = Math.round(clamp(FIG_MIN, fig, (FIG_MAX * W) / DESIGN_W));
  const up = Math.max(0, Math.floor((fig - figH) / 2));
  const heroH = Math.min(
    ((W - COL_SIDE) * 9) / 16,
    figH - HERO_CAPTION_ROOM + 2 * up + chipRows * chipH - HERO_CHIP_MARGIN
  );
  return { fsS, blockH, ctaH, ctaM, chipH, gapT, chipRows, figH, up, heroH };
}

/**
 * v12 (James 2026-12-06): the thumbnail is the column's whole width (the screen less 22 px on
 * each side), 16:9, at every screen height; the neighbour waits outside the screen.
 */
const V12_HERO_SIDE = 44;
/** The thumbnail leaves this much of the picture's room (its caption). */
const V12_HERO_ROOM = 30;
/** On a short screen the free space under the thumbnail gives way first, down to this. */
const V12_SPARE_MIN = 8;
/** Then the headline gets smaller, at most down to this scale. */
const V12_FS_MIN = 0.72;
/** The caption under the thumbnail: this far below it. */
const V12_CAPTION_GAP = 9;
/** The domain row over the headline (the design keeps the old domain row's 44 + 7 in hbH). */
const V12_CHIP_ROW = 44;
const V12_BLOCK_EXTRA = 51;

export interface HomeV12Dims {
  fsS: number;
  /** The headline's block keeps at least this height (the design's hbP). */
  blockH: number;
  ctaH: number;
  ctaM: number;
  gapT: number;
  /** The thumbnail (16:9) and the room it takes with its caption. */
  heroW: number;
  heroH: number;
  figH: number;
  captionTop: number;
}

/**
 * The home's layout of design v12 (2026-12-05, its dim()): the domain chips over the headline,
 * one evidence thumbnail under the buttons in place of the number picture, the app's menu at the
 * bottom. Same reading of the app's screen as homeDims.
 */
export function homeV12Dims(
  width: number,
  vh: number,
  pad: { top: number; bottom: number }
): HomeV12Dims {
  const W = clamp(W_MIN, Math.round(width) || DESIGN_W, W_MAX);
  const H = clamp(
    H_MIN,
    Math.round(vh - pad.top - pad.bottom + DESIGN_TOP + DESIGN_BOTTOM) || DESIGN_H,
    H_MAX
  );
  const t = clamp(0, (DESIGN_H - H) / SHRINK_SPAN, 1);
  const ctaH = Math.round(64 - 12 * t);
  const ctaM = Math.round(20 - 8 * t);
  const chipH = Math.round(44 - 4 * t);
  const gapT = Math.round(22 - 16 * t);
  const heroW = W - V12_HERO_SIDE;
  const heroH = (heroW * 9) / 16;
  const blockOf = (s: number): number =>
    Math.ceil(V12_BLOCK_EXTRA + BLOCK_LINES * BLOCK_LINE_PX * s * LINE_HEIGHT);
  let fsS = clamp(0.87, W / DESIGN_W, 1.1) * (1 - 0.2 * t);
  // what is left for the free space once the thumbnail has its whole width
  const free = (): number =>
    H -
    (DESIGN_TOP + HEAD_H + gapT + blockOf(fsS) + ctaM + ctaH + STRIP_H + DESIGN_BOTTOM) -
    chipH -
    (heroH + V12_HERO_ROOM);
  const short = V12_SPARE_MIN - free();
  if (short > 0) {
    const perScale = BLOCK_LINES * BLOCK_LINE_PX * LINE_HEIGHT;
    fsS = Math.max(V12_FS_MIN, fsS - short / perScale);
  }
  const hbH = blockOf(fsS);
  return {
    fsS,
    blockH: hbH - V12_CHIP_ROW,
    ctaH,
    ctaM,
    gapT,
    heroW,
    heroH,
    figH: heroH + V12_HERO_ROOM,
    captionTop: heroH + V12_CAPTION_GAP,
  };
}

/** The design's headline sizes by length (non-space characters), before the scale. */
export function homeHeadlinePx(text: string, fsS: number): number {
  const n = text.replace(/\s/g, '').length;
  const px = n <= 24 ? 37 : n <= 36 ? 34 : 27;
  return Math.round(px * fsS * 10) / 10;
}

/** With one chip row: which half shows first (the chosen domain's). */
export function chipHalf(index: number): 0 | 1 {
  return index < 4 ? 0 : 1;
}
