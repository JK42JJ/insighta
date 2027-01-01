import { useEffect, useMemo, useRef, useState } from 'react';

import { youtubeThumb } from '@/features/morning-feed/feed-format';
import {
  buildDisc,
  easeOut,
  hitEvidence,
  projectDot,
  secondLabel,
  seedOf,
  turnToFront,
  type Disc,
  type DiscView,
  type HomeEvidence,
} from '@/features/morning-feed/home-source-model';
import './watch-home.css';

/**
 * @deprecated 2026-12-02: the home draws HomeSourceFigure (design v9, the number picture) instead.
 * Kept with its tests until the number picture has been on a phone.
 */
/*
 * The home's source picture (design "Insighta Home Concept v5" 6a/6b, 2026-12-01): a wide disc of
 * pale dots seen from above, turning slowly, with one dark dot per evidence video of the shown
 * brief. A dark dot under the finger turns to the far side, clear of its card, and shows its
 * video (title, channel, second); the arrow opens the brief. While a video is shown, a touch
 * anywhere else on the home puts it away.
 *
 * Place and size (James 2026-12-01, after the first try on a phone): the disc is as wide as the
 * screen whatever height is left (it was shrunk to the room under the button and read as a smear
 * behind the chips); its middle sits in the gap between the button and the chips, and what runs
 * under the chips is drawn faintly so the chip names stay clear. The disc is the same for every
 * domain: changing the domain changes the dark dots only, nothing appears again. It turns slowly
 * all the time, stands still while a dark dot is chosen, while another screen covers the home
 * and while the page is hidden. Reduced motion: drawn at once, nothing moves. The app's ground
 * colour, headline motion, date and chips are as they were. Colours are the home's tokens
 * (watch-home.css), read from the element.
 */

/** The design's drawing is 390 px wide; wider screens draw it a little larger at most. */
const DESIGN_W = 390;
const SCALE_MAX = 1.15;
/** The disc's middle: this share of the gap under the button, within these bounds (px). */
const CENTER_AT = 0.55;
const CENTER_MIN = 40;
const CENTER_MAX = 130;
/** Below this height there is no room for the picture. */
export const DISC_MIN_H = 150;
/** The pale dots are one picture for the whole home. */
const DISC_SEED = seedOf('insighta-home-source');
const ENTER_MS = 1500;
const EVIDENCE_IN_MS = 500;
const TURN_MS = 700;
/** Radians per second (the middle turns faster than the rim). */
const TURN_SPEED = 0.04;
/** The disc comes in from this much turned away, slightly larger. */
const TURN_IN = -0.55;
const ZOOM_IN = 0.1;
const TOP_FADE_PX = 44;
/** Pale dots under the chips keep this share of their strength. */
const UNDER_CHIPS = 0.35;

export interface HomeSourceDiscProps {
  /** Names the brief (field and date): its dark dots have their own places. */
  briefKey: string;
  evidence: HomeEvidence[];
  /** The arrow of a shown evidence video. */
  onOpen: (videoId: string) => void;
  /** The home is not drawn yet (its fonts): the picture waits with it. */
  hidden?: boolean;
  /** Another screen covers the home: the disc stands still. */
  paused?: boolean;
}

interface Tones {
  pale: string;
  mid: string;
  dark: string;
}

function tonesOf(el: Element): Tones {
  const css = getComputedStyle(el);
  const v = (name: string): string => css.getPropertyValue(name).trim();
  return { pale: v('--h-dot-pale'), mid: v('--h-dot-mid'), dark: v('--h-dot-dark') };
}

function reducedMotion(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

interface Room {
  /** The picture's width and height (to the bottom of the screen). */
  w: number;
  h: number;
  /** From its top to where the chips begin. */
  gap: number;
}

interface Shot {
  phi: number;
  /** The entrance, 0..1. */
  tin: number;
  /** The dark dots coming in, 0..1. */
  evIn: number;
  sel: number | null;
}

function draw(
  c: CanvasRenderingContext2D,
  dots: Disc['dots'],
  evidence: Disc['evidence'],
  view: DiscView & Room,
  tones: Tones,
  s: Shot,
  places: Array<[number, number]>
): void {
  c.clearRect(0, 0, view.w, view.h);
  const zoom = 1 + ZOOM_IN * (1 - easeOut(s.tin));
  for (const tone of [0, 1] as const) {
    c.fillStyle = tone === 0 ? tones.pale : tones.mid;
    for (const p of dots) {
      if (p.tone !== tone) continue;
      const a = easeOut((s.tin - p.delay) / 0.45);
      if (a <= 0) continue;
      const q = projectDot(p, s.phi, view, zoom);
      if (q[0] < -4 || q[0] > view.w + 4 || q[1] < 0 || q[1] > view.h + 4) continue;
      const top = Math.min(1, q[1] / TOP_FADE_PX);
      const low = q[1] > view.gap ? UNDER_CHIPS : 1;
      c.globalAlpha = a * p.fade * (0.4 + 0.6 * q[2]) * top * low;
      c.beginPath();
      c.arc(q[0], q[1], (tone === 0 ? 1 : 1.25) * (0.6 + 0.55 * q[2]), 0, Math.PI * 2);
      c.fill();
    }
  }
  places.length = evidence.length;
  evidence.forEach((p, k) => {
    const z = easeOut(Math.min(s.tin, s.evIn));
    const q = projectDot(p, s.phi, view, zoom);
    places[k] = [q[0], q[1]];
    if (z <= 0) return;
    const r = 2.6 * (0.8 + 0.4 * q[2]);
    c.globalAlpha = z * (s.sel == null ? 0.9 : s.sel === k ? 1 : 0.4);
    c.fillStyle = tones.dark;
    c.beginPath();
    c.arc(q[0], q[1], r, 0, Math.PI * 2);
    c.fill();
    if (s.sel === k) {
      c.globalAlpha = 1;
      c.strokeStyle = tones.dark;
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(q[0], q[1], r + 4.5, 0, Math.PI * 2);
      c.stroke();
    }
  });
  c.globalAlpha = 1;
}

export function HomeSourceDisc(p: HomeSourceDiscProps): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const places = useRef<Array<[number, number]>>([]);
  const count = p.evidence.length;

  const dots = useMemo(() => buildDisc(DISC_SEED, 0).dots, []);
  const evidence = useMemo(
    () => buildDisc(seedOf(p.briefKey), count, 0).evidence,
    [p.briefKey, count]
  );

  /** What the running picture reads: kept in one place so the loop never restarts for them. */
  const live = useRef({
    phi: 0,
    enterAt: -1,
    evidenceAt: 0,
    turn: null as { from: number; to: number; at: number } | null,
    sel: null as number | null,
    evidence,
    redraw: null as (() => void) | null,
  });

  // the picture begins under the button and runs to the bottom of the screen, the full width,
  // under the chips; its box is the gap under the button, as before
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const col = el.closest('.mf-home-col');
    const read = (): void => {
      const r = el.getBoundingClientRect();
      const all = col?.getBoundingClientRect();
      const next = {
        w: Math.round(all ? all.width : r.width),
        h: Math.round(all ? all.bottom - r.top : r.height),
        gap: Math.round(r.height),
      };
      setRoom((was) =>
        was && was.w === next.w && was.h === next.h && was.gap === next.gap ? was : next
      );
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (col) ro.observe(col);
    return () => ro.disconnect();
  }, []);

  const roomy = !!room && room.h >= DISC_MIN_H;

  // another brief: nothing chosen, its dark dots come in
  useEffect(() => {
    setSel(null);
  }, [p.briefKey]);
  useEffect(() => {
    const l = live.current;
    l.evidence = evidence;
    l.evidenceAt = performance.now();
    l.redraw?.();
  }, [evidence]);

  // a chosen dot turns to the far side; let go, the disc turns on from where it is
  useEffect(() => {
    const l = live.current;
    l.sel = sel;
    const dot = sel != null ? l.evidence[sel] : undefined;
    l.turn = dot ? { from: l.phi, to: turnToFront(dot, l.phi), at: performance.now() } : null;
    l.redraw?.();
  }, [sel]);

  // the picture: one loop while it is seen, a single drawing when nothing may move
  const { hidden, paused } = p;
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !room || !roomy || hidden) return undefined;
    const c = cv.getContext?.('2d');
    if (!c) return undefined;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(room.w * dpr);
    cv.height = Math.round(room.h * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const view = {
      ...room,
      cx: room.w / 2,
      cy: Math.max(CENTER_MIN, Math.min(CENTER_MAX, room.gap * CENTER_AT)),
      scale: Math.min(SCALE_MAX, room.w / DESIGN_W),
    };
    const tones = tonesOf(cv);
    const l = live.current;
    const still = reducedMotion();
    if (l.enterAt < 0) l.enterAt = performance.now();

    const paint = (now: number): void => {
      const tin = still ? 1 : Math.min(1, (now - l.enterAt) / ENTER_MS);
      const evIn = still ? 1 : Math.min(1, (now - l.evidenceAt) / EVIDENCE_IN_MS);
      if (l.turn) {
        const u = still ? 1 : Math.min(1, (now - l.turn.at) / TURN_MS);
        l.phi = l.turn.from + (l.turn.to - l.turn.from) * easeOut(u);
      }
      draw(
        c,
        dots,
        l.evidence,
        view,
        tones,
        { phi: l.phi + TURN_IN * (1 - easeOut(tin)), tin, evIn, sel: l.sel },
        places.current
      );
    };

    let raf = 0;
    let last = performance.now();
    let skip = false;
    const moving = (): boolean => !still && !paused && !document.hidden;
    const frame = (now: number): void => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!l.turn) l.phi += dt * TURN_SPEED;
      // the slow turn needs every other frame only
      skip = !skip;
      const busy =
        l.turn !== null || now - l.enterAt < ENTER_MS || now - l.evidenceAt < EVIDENCE_IN_MS;
      if (busy || !skip) paint(now);
      if (moving()) raf = requestAnimationFrame(frame);
    };
    const start = (): void => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (moving()) raf = requestAnimationFrame(frame);
      // standing still: as it is when every motion has ended
      else paint(performance.now() + ENTER_MS);
    };
    l.redraw = () => {
      if (!moving()) paint(performance.now() + ENTER_MS);
    };
    start();
    document.addEventListener('visibilitychange', start);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', start);
      l.redraw = null;
    };
  }, [room, roomy, hidden, paused, dots]);

  /** A touch at this place of the screen: a dark dot there is chosen, anything else lets go. */
  const tapAt = (x: number, y: number): void => {
    const r = canvas.current?.getBoundingClientRect();
    const hit = r ? hitEvidence(places.current, x - r.left, y - r.top) : null;
    setSel((was) => (hit == null || hit === was ? null : hit));
  };

  const shown = sel != null ? p.evidence[sel] : undefined;
  const thumb = shown ? youtubeThumb(shown.videoId) : undefined;

  return (
    <div
      className="mf-home-disc"
      ref={box}
      data-testid="mf-home-disc"
      data-roomy={roomy ? '' : undefined}
    >
      {roomy ? (
        <>
          <div className="mf-home-disc-layer" style={{ height: room ? room.h : 0 }}>
            <canvas
              ref={canvas}
              className="mf-home-disc-canvas"
              data-testid="mf-home-disc-canvas"
              role="img"
              aria-label="이 한 줄이 어디서 왔는지"
              onClick={(e) => tapAt(e.clientX, e.clientY)}
            />
          </div>
          {/* the same choice without the picture (screen readers, keyboards) */}
          <div className="mf-home-sr">
            {p.evidence.map((v, k) => (
              <button
                key={v.videoId}
                type="button"
                data-testid="mf-home-evidence-pick"
                aria-pressed={sel === k}
                onClick={() => setSel((was) => (was === k ? null : k))}
              >
                {v.title}
              </button>
            ))}
          </div>
          {/* while a video is shown, a touch anywhere else on the home puts it away (and does
              nothing else); a touch on another dark dot shows that one */}
          {shown ? (
            <div
              className="mf-home-evidence-away"
              data-testid="mf-home-evidence-away"
              aria-hidden="true"
              onClick={(e) => tapAt(e.clientX, e.clientY)}
            />
          ) : null}
          {shown ? (
            <div className="mf-home-evidence" data-testid="mf-home-evidence">
              {thumb ? (
                <img className="mf-home-evidence-thumb" src={thumb} alt="" draggable={false} />
              ) : (
                <span className="mf-home-evidence-thumb" />
              )}
              <span className="mf-home-evidence-text">
                <span className="mf-home-evidence-title" data-testid="mf-home-evidence-title">
                  {shown.title}
                </span>
                <span className="mf-home-evidence-sub">
                  {shown.t === undefined
                    ? shown.channel
                    : shown.channel + ' · ' + secondLabel(shown.t)}
                </span>
              </span>
              <button
                type="button"
                className="mf-home-evidence-go"
                data-press="fill"
                data-testid="mf-home-evidence-go"
                aria-label="브리프 읽기"
                onClick={() => p.onOpen(shown.videoId)}
              >
                →
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
