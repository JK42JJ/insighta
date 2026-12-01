import { useEffect, useRef, useState } from 'react';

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

/*
 * The home's source picture (design "Insighta Home Concept v5" 6a/6b, 2026-12-01): a disc of
 * pale dots seen from above, with one dark dot per evidence video of the shown brief. A dark dot
 * under the finger turns to the far side, clear of its card, and shows its video (title, channel, second); the arrow
 * opens the brief. The disc lies under the button down to the bottom of the screen, the chips on
 * top of it. Decisions 2026-12-01 (James): the disc moves once when it appears and then
 * stands still (no turning on its own); the domain chips stay; the app's ground colour, headline
 * motion and date stay. Reduced motion: drawn at once, nothing moves. Colours are the home's
 * tokens (watch-home.css), read from the element.
 */

/** The design's drawing is 390 px wide; the disc's centre is this far down in it. */
const DESIGN_W = 390;
const CENTER_Y = 152;
/** The disc's centre is this far down its room: its near side runs under the chips. */
const CENTER_AT = 0.46;
/** Below this height there is no room for the picture. */
export const DISC_MIN_H = 150;
const FIRST_IN_MS = 1500;
const NEXT_IN_MS = 600;
const TURN_MS = 700;
/** The disc comes in from this much turned away, slightly larger. */
const TURN_IN = -0.55;
const ZOOM_IN = 0.1;
const TOP_FADE_FROM = 26;
const TOP_FADE_PX = 50;

export interface HomeSourceDiscProps {
  /** Names the brief (field and date): the same brief always has the same disc. */
  briefKey: string;
  evidence: HomeEvidence[];
  /** The arrow of a shown evidence video. */
  onOpen: (videoId: string) => void;
  /** The home is not drawn yet (its fonts): the picture waits with it. */
  hidden?: boolean;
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

function draw(
  c: CanvasRenderingContext2D,
  disc: Disc,
  view: DiscView & { w: number; h: number },
  tones: Tones,
  phi: number,
  tin: number,
  sel: number | null,
  places: Array<[number, number]>
): void {
  c.clearRect(0, 0, view.w, view.h);
  const zoom = 1 + ZOOM_IN * (1 - easeOut(tin));
  for (const tone of [0, 1] as const) {
    c.fillStyle = tone === 0 ? tones.pale : tones.mid;
    for (const p of disc.dots) {
      if (p.tone !== tone) continue;
      const a = easeOut((tin - p.delay) / 0.45);
      if (a <= 0) continue;
      const q = projectDot(p, phi, view, zoom);
      if (q[0] < -4 || q[0] > view.w + 4 || q[1] < 0 || q[1] > view.h + 4) continue;
      const top = Math.min(1, Math.max(0, (q[1] - TOP_FADE_FROM * view.scale) / TOP_FADE_PX));
      c.globalAlpha = a * p.fade * (0.35 + 0.65 * q[2]) * top;
      c.beginPath();
      c.arc(q[0], q[1], (tone === 0 ? 0.8 : 1.05) * (0.6 + 0.55 * q[2]), 0, Math.PI * 2);
      c.fill();
    }
  }
  disc.evidence.forEach((p, k) => {
    const z = easeOut((tin - p.delay) / 0.3);
    const q = projectDot(p, phi, view, zoom);
    places[k] = [q[0], q[1]];
    if (z <= 0) return;
    const r = 2.4 * (0.8 + 0.4 * q[2]);
    c.globalAlpha = z * (sel == null ? 0.85 : sel === k ? 1 : 0.4);
    c.fillStyle = tones.dark;
    c.beginPath();
    c.arc(q[0], q[1], r, 0, Math.PI * 2);
    c.fill();
    if (sel === k) {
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
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const places = useRef<Array<[number, number]>>([]);
  /** The disc's turn now, kept over redraws. */
  const turn = useRef(0);
  const raf = useRef<number | null>(null);
  const shownOnce = useRef(false);
  /** The brief whose entrance was played. */
  const enteredFor = useRef('');
  const selRef = useRef<number | null>(null);
  selRef.current = sel;
  const count = p.evidence.length;

  // the picture begins under the button and runs to the bottom of the screen, the full width,
  // under the chips (decision 2026-12-01); its box is the gap under the button, as before
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const col = el.closest('.mf-home-col');
    const read = (): void => {
      const r = el.getBoundingClientRect();
      const all = col?.getBoundingClientRect();
      const w = Math.round(all ? all.width : r.width);
      const h = Math.round(all ? all.bottom - r.top : r.height);
      setSize((was) => (was && was.w === w && was.h === h ? was : { w, h }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (col) ro.observe(col);
    return () => ro.disconnect();
  }, []);

  const roomy = !!size && size.h >= DISC_MIN_H;

  // another brief: nothing chosen
  useEffect(() => {
    setSel(null);
  }, [p.briefKey]);

  // draw: the entrance once per brief, then still; a chosen dot turns to the far side
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !size || !roomy || p.hidden) return undefined;
    const c = cv.getContext?.('2d');
    if (!c) return undefined;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scale = Math.min(size.w / DESIGN_W, size.h / (CENTER_Y * 2));
    const view = { w: size.w, h: size.h, cx: size.w / 2, cy: size.h * CENTER_AT, scale };
    const disc = buildDisc(seedOf(p.briefKey), count);
    const tones = tonesOf(cv);
    const still = reducedMotion();
    const chosen = selRef.current;
    const from = turn.current;
    const to =
      chosen != null && disc.evidence[chosen] ? turnToFront(disc.evidence[chosen], from) : from;
    const inMs = shownOnce.current ? NEXT_IN_MS : FIRST_IN_MS;
    const entering = !still && chosen == null && enteredFor.current !== p.briefKey;
    enteredFor.current = p.briefKey;
    shownOnce.current = true;
    if (still || (!entering && to === from)) {
      turn.current = to;
      draw(c, disc, view, tones, to, 1, chosen, places.current);
      return undefined;
    }
    const t0 = performance.now();
    const frame = (now: number): void => {
      const u = Math.min(1, (now - t0) / (entering ? inMs : TURN_MS));
      const phi = entering ? from + TURN_IN * (1 - easeOut(u)) : from + (to - from) * easeOut(u);
      draw(c, disc, view, tones, phi, entering ? u : 1, selRef.current, places.current);
      if (u < 1) raf.current = requestAnimationFrame(frame);
      else turn.current = entering ? from : to;
    };
    raf.current = requestAnimationFrame(frame);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, [size, roomy, p.briefKey, p.hidden, count, sel]);

  const tap = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    const hit = hitEvidence(places.current, e.clientX - r.left, e.clientY - r.top);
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
          <div className="mf-home-disc-layer" style={{ height: size ? size.h : 0 }}>
            <canvas
              ref={canvas}
              className="mf-home-disc-canvas"
              data-testid="mf-home-disc-canvas"
              role="img"
              aria-label="이 한 줄이 어디서 왔는지"
              onClick={tap}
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
