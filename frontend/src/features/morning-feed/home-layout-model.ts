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
 * v12 layout rules (James 2026-12-10): the home is three zones in the room between the top
 * padding and the app's menu. Head (logo row, domain row), body (headline, buttons), video
 * (thumbnail, title, channel and count) which sits on the menu. Sizes are fixed; the height left
 * over is shared among the four gaps by fixed weights, so the proportions are the same on every
 * phone. When the height is short the headline gets a little smaller so the gaps keep some room,
 * then the gaps go down to their minimums, then the headline down to its smallest, then the
 * thumbnail's height (it keeps the column's width and is cropped).
 */
const V12_HERO_SIDE = 44;
const V12_HEAD_H = 44;
const V12_DOM_H = 44;
const V12_BTN_H = 44;
/** Under the thumbnail: its title line, then the channel and count row. */
const V12_CAPTION_ROOM = 30;
const V12_CAPTION_GAP = 9;
const V12_ROW_H = 26;
/** Between the video zone and the menu. */
const V12_END_GAP = 12;
/** The gaps in order: head to domains, domains to headline, headline to buttons, buttons to thumbnail. */
const V12_GAP_MIN = [6, 8, 12, 14] as const;
/** The design's gaps on its 390 x 844 screen: the share each takes of the height left over. */
const V12_GAP_WEIGHT = [22, 10, 29, 50] as const;
const V12_FS_MIN = 0.72;
/** The headline first gives way only down to this, while the gaps still have this much to share. */
const V12_FS_EASY = 0.85;
const V12_GAP_EASY = 80;
/** The thumbnail is never lower than this share of its width. */
const V12_HERO_MIN_RATIO = 0.38;
/** The design's room between its top padding and its menu (844 - 51 - 46). */
const V12_DESIGN_ROOM = 747;

export interface HomeV12Dims {
  fsS: number;
  /** Head to the domain row. */
  gapT: number;
  /** Domain row to the headline's first line (the same place whatever its line count). */
  headGap: number;
  /** Headline to the buttons. */
  ctaGap: number;
  ctaH: number;
  /** Buttons to the thumbnail at least (a headline under four lines leaves more). */
  thumbGap: number;
  /** Video zone to the menu. */
  endGap: number;
  /** The thumbnail and the room it takes with its title line. */
  heroW: number;
  heroH: number;
  figH: number;
  captionTop: number;
  /** Height the zones and minimum gaps need beyond the room: 0 when everything fits. */
  over: number;
}

/**
 * The home's layout of design v12. `pad.top` is the column's top padding with the safe area,
 * `pad.bottom` the app menu's height with the safe area.
 */
export function homeV12Dims(
  width: number,
  vh: number,
  pad: { top: number; bottom: number }
): HomeV12Dims {
  const w = Math.round(width) || DESIGN_W;
  const room = Math.round(vh - pad.top - pad.bottom) || V12_DESIGN_ROOM;
  const heroW = Math.max(0, w - V12_HERO_SIDE);
  let heroH = (heroW * 9) / 16;
  let fsS = clamp(0.87, clamp(W_MIN, w, W_MAX) / DESIGN_W, 1.1);
  const perScale = BLOCK_LINES * BLOCK_LINE_PX * LINE_HEIGHT;
  const minGaps = V12_GAP_MIN.reduce((x, y) => x + y, 0);
  const spare = (): number =>
    room -
    (V12_HEAD_H + V12_DOM_H + Math.ceil(perScale * fsS) + V12_BTN_H) -
    (heroH + V12_CAPTION_ROOM + V12_ROW_H + V12_END_GAP);
  const tight = V12_GAP_EASY - spare();
  if (tight > 0) fsS = Math.max(Math.min(fsS, V12_FS_EASY), fsS - tight / perScale);
  let short = minGaps - spare();
  if (short > 0) {
    fsS = Math.max(V12_FS_MIN, fsS - short / perScale);
    short = minGaps - spare();
  }
  if (short > 0) {
    heroH = Math.max(heroW * V12_HERO_MIN_RATIO, heroH - short);
    short = minGaps - spare();
  }
  const extra = Math.max(0, spare() - minGaps);
  const weights = V12_GAP_WEIGHT.reduce((x, y) => x + y, 0);
  const gap = (i: number): number =>
    Math.round(V12_GAP_MIN[i] + (extra * V12_GAP_WEIGHT[i]) / weights);
  return {
    fsS,
    gapT: gap(0),
    headGap: gap(1),
    ctaGap: gap(2),
    ctaH: V12_BTN_H,
    thumbGap: gap(3),
    endGap: V12_END_GAP,
    heroW,
    heroH,
    figH: heroH + V12_CAPTION_ROOM,
    captionTop: heroH + V12_CAPTION_GAP,
    over: Math.max(0, Math.ceil(short)),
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
