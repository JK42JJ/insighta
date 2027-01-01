import type { MorningPage } from '@/features/morning-cards/api';

/*
 * The home's source picture (design "Insighta Home Concept v5", 2026-12-01; work order
 * WO-2026-12-01-home-source-disc), pure and unit tested: the evidence of a brief's headline, the
 * dots of the disc and where they are drawn. Step 1 has no counts from the server, so the number
 * of pale dots says nothing (DISC_DOTS is a drawing value); only the dark dots are real, one per
 * evidence video of the brief.
 */

/** A video the brief's headline rests on. */
export interface HomeEvidence {
  videoId: string;
  title: string;
  channel: string;
  /** The first second the brief cites in it; absent = cited without a second. */
  t?: number;
}

/** At most this many dark dots (a brief has 4 to 6 evidence videos). */
export const EVIDENCE_MAX = 6;

/**
 * The videos of a brief shown under its number: every video on the page, whatever its role
 * (James 2026-12-03: all cards show when the number is tapped; `support` alone gave 2 of 4-6).
 * A brief from before the roles (2026-11-22) gives the videos its core sentences cite. In the
 * brief's own video order.
 */
export function evidenceOf(page: MorningPage): HomeEvidence[] {
  const first = new Map<string, number>();
  for (const c of page.core) {
    for (const s of c.sources) {
      const was = first.get(s.video_id);
      if (was === undefined || s.t < was) first.set(s.video_id, s.t);
    }
  }
  const withRole = page.videos.some((v) => v.role !== undefined);
  return page.videos
    .filter((v) => withRole || first.has(v.video_id))
    .slice(0, EVIDENCE_MAX)
    .map((v) => {
      const t = first.get(v.video_id);
      return {
        videoId: v.video_id,
        title: v.title,
        channel: v.channel,
        ...(t === undefined ? {} : { t }),
      };
    });
}

/** 95 -> '1:35', 3725 -> '1:02:05'. */
export function secondLabel(t: number): string {
  const s = Math.max(0, Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
}

/** Pale dots drawn (a drawing value, not a count of anything). */
export const DISC_DOTS = 1200;
/** The disc is seen from this far (px) and this much from above. */
const FOCAL = 700;
const DEPTH = 0.8;
const TILT = 0.36;
const TAU = Math.PI * 2;

/** One pale dot: polar place on the disc, height off it, and how it is drawn. */
export interface DiscDot {
  r: number;
  th: number;
  h: number;
  /** Turns this much per unit of the disc's turn (the middle turns faster). */
  w: number;
  /** Fades out towards the rim (0..1). */
  fade: number;
  /** Appears this late in the entrance (0..1). */
  delay: number;
  /** Tone index (0 pale, 1 middle). */
  tone: 0 | 1;
}

/** One dark dot (evidence). */
export interface DiscEvidenceDot {
  r: number;
  th: number;
  h: number;
  w: number;
  delay: number;
}

export interface Disc {
  dots: DiscDot[];
  evidence: DiscEvidenceDot[];
}

/** A number from a text: the same brief always has the same disc. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: the same seed gives the same numbers. */
function randomOf(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** Ease out (cubic), clamped. */
export const easeOut = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3);

const speedOf = (r: number): number => 0.55 + 70 / (r + 70);

/** The disc of one brief: two faint arms of pale dots, dense in the middle, and its evidence. */
export function buildDisc(seed: number, evidenceCount: number, dots = DISC_DOTS): Disc {
  const r = randomOf(seed);
  const bell = (): number => (r() + r() + r() + r() - 2) / 0.58;
  const out: DiscDot[] = [];
  for (let i = 0; i < dots; i++) {
    const rad = -Math.log(Math.max(1e-6, r() * r())) * 75;
    out.push({
      r: rad,
      th: Math.floor(r() * 2) * Math.PI + rad * 0.011 + bell() * 0.75,
      h: bell() * (4 + 10 * Math.exp(-rad / 120)),
      w: speedOf(rad),
      fade: clamp01((520 - rad) / 220),
      delay: Math.min(0.55, (rad / 500) * 0.5),
      tone: r() < 0.3 ? 1 : 0,
    });
  }
  const n = Math.max(0, Math.min(EVIDENCE_MAX, Math.floor(evidenceCount)));
  const a0 = r() * TAU;
  const evidence: DiscEvidenceDot[] = [];
  for (let k = 0; k < n; k++) {
    const rad = 60 + r() * 100;
    evidence.push({
      r: rad,
      th: a0 + (k * TAU) / Math.max(1, n) + (r() - 0.5) * 0.5,
      h: bell() * 3,
      w: speedOf(rad),
      delay: 0.5 + k * 0.04,
    });
  }
  return { dots: out, evidence };
}

export interface DiscView {
  /** Centre of the disc in the drawing (px). */
  cx: number;
  cy: number;
  /** 1 = the design's size (a 390 px wide drawing). */
  scale: number;
}

/** Where a dot is drawn at disc turn `phi`: x, y and how near it is (0 far .. 1 near). */
export function projectDot(
  p: { r: number; th: number; h: number; w: number },
  phi: number,
  view: DiscView,
  zoom = 1
): [number, number, number] {
  const a = p.th + phi * p.w;
  const z = p.r * Math.sin(a);
  const s = FOCAL / (FOCAL - z * DEPTH);
  const k = s * zoom * view.scale;
  return [
    view.cx + p.r * Math.cos(a) * k,
    view.cy + (z * TILT - p.h) * k,
    clamp01((s - 0.7) / 0.8),
  ];
}

/** The disc turn nearest to `current` at which the dot is at the far side, in the middle (clear of its card). */
export function turnToFront(p: { th: number; w: number }, current: number): number {
  const base = (-Math.PI / 2 - p.th) / p.w;
  const period = TAU / p.w;
  return base + Math.round((current - base) / period) * period;
}

/** The evidence dot under a touch (within `reach` px), nearest first; null = none. */
export function hitEvidence(
  places: ReadonlyArray<readonly [number, number]>,
  x: number,
  y: number,
  reach = 18
): number | null {
  let hit: number | null = null;
  let best = reach;
  places.forEach((q, k) => {
    const d = Math.hypot(q[0] - x, q[1] - y);
    if (d < best) {
      best = d;
      hit = k;
    }
  });
  return hit;
}
