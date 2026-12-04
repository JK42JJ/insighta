import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { ensureHomeFonts, waitHomeFonts } from '@/features/morning-feed/watch-home-fonts';
import { HomeHead } from '@/features/morning-feed/HomeHead';
import { HomeSourceFigure } from '@/features/morning-feed/HomeSourceFigure';
import { chipHalf, homeDims, homeHeadlinePx } from '@/features/morning-feed/home-layout-model';
import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { BRIEF_PERSONA_COPY } from '@/features/morning-feed/brief-persona';
import { PersonaFigure } from '@/features/morning-feed/PersonaFigure';
import {
  headlineSize,
  HEADLINE_SWIPE_PX,
  HEADLINE_TAP_SLOP_PX,
  HOME_BUTTON_LABEL,
  homeTint,
  nextWithPage,
  seenDateLabel,
} from '@/features/morning-feed/watch-home-model';
import type { Frame } from '@/features/morning-feed/watch-r3-layout';
import { AccountSheet, type R3AccountView } from '@/features/morning-feed/watch-r3-screens';
import { SkeletonLines } from '@/features/morning-feed/SkeletonLines';
import { useSkeleton } from '@/features/morning-feed/use-skeleton';
import './watch-home.css';

/*
 * Daily home (design handoff "design_handoff_insighta_home", HomeMotionPhone.dc.html is the
 * reference): the newest headline of the chosen domain with the button into its brief in the
 * middle, the domain chips at the bottom, the date (past briefs) and the account at the top
 * (decision 2026-11-25). Light background only (decision 2026-11-14).
 *
 * Motion (README "헤드라인이 만들어지는 모습"): the headline settles in reading order, opacity only, every word
 * 0->1 in 700 ms, one after another. Entrance: the headline, then the date, the domain name and the
 * button 0->1 in the headline's last 400 ms; the chips 0->1 300 ms at 450 ms. Domain switch: the
 * chip, the domain name and the date change at once (the chip's colour in 0.2 s), the headline
 * fades out 180 ms ease-in, the text changes and settles while the domain name and the button
 * slide from where they were in 300 ms cubic-bezier(.2,.8,.2,1). Taps during a switch are
 * ignored, except on the headline (below). A tap on the headline opens its brief; a swipe down
 * moves to the next domain with a brief, a swipe up to the one before, round again; a swipe during
 * a switch is kept and done after it (James 2026-12-02: tap opens, swipe up/down, down = next; it
 * was a tap that rolled, then for a few hours a sideways swipe, then up = next). The ground carries the domain's colour from the bottom up,
 * changing in 1 s (design "Insighta App Prototype", 2026-11-25). Reduced motion: no motion at all. The motion waits for the fonts at most 1.5 s.
 */

export interface HomeChip {
  /** Goal cell label (the domain). */
  cell: string;
  title: string;
}

export interface HomeHeadline {
  headline: string;
  seenDate: string;
}

export interface WatchHomeProps {
  frame: Frame & { width: number };
  account?: R3AccountView;
  chips: HomeChip[];
  /** Domains with a page: their newest headline and seen date. */
  pages: Record<string, HomeHeadline>;
  /** The last watched domain (it has a page). */
  initial: string;
  /** A chip of a domain without a brief (none are shown to participants). */
  onOpen: (cell: string) => void;
  /** The button or a tap on the headline: that domain's brief. */
  onOpenPage: (cell: string, via?: 'headline') => void;
  /** The date in the head: past briefs, from the shown brief's date (absent = date text only). */
  onPast?: (cell: string, date: string) => void;
  /** A domain was chosen with its chip. */
  onShow?: (cell: string) => void;
  /** A later home of the same visit: its fonts are in, so it is drawn at once, without entrance. */
  settled?: boolean;
  /** The domain whose headline to show from now on (the one read last); changed while covered. */
  show?: string;
  /** This home is the screen on top (its headline is seen). */
  onTop?: boolean;
  /** A headline is on screen. */
  onHeadline?: (cell: string) => void;
  /** The domain was changed, with a chip or by swiping the headline. */
  onSwitch?: (from: string, to: string, how: 'chip' | 'headline') => void;
  /**
   * The number picture under the button (design v9, 2026-12-02): the evidence videos of each
   * domain's shown brief, as far as they are read. Absent = no picture, the home as before.
   */
  evidence?: Record<string, HomeEvidence[]>;
  /** Videos each domain's shown brief was made from (the server's count), where known. */
  seen?: Record<string, number>;
  /** A thumbnail under the number: that brief, at the line citing the video (James 2026-12-03). */
  onEvidence?: (cell: string, video: HomeEvidence) => void;
  /** The 카톡 button: send the shown brief to KakaoTalk (absent = no button). */
  onKakao?: (cell: string) => void;
  /** The bookmark (design v9 2026-12-04): whether the domain's shown headline is saved. */
  isSaved?: (cell: string) => boolean;
  /** The bookmark was tapped: save (true) or unsave the domain's shown headline (absent = no bookmark). */
  onSave?: (cell: string, to: boolean) => void;
}

/** One word of the headline. */
const WORD_MS = 700;
const WORD_EASE = 'cubic-bezier(.4,0,.2,1)';
/** From one word to the next; all the words have begun within WORDS_MS. */
const WORD_STEP_MS = 40;
const WORDS_MS = 400;
/** The date, the domain name and the button: the headline's last part. */
const REST_IN_MS = 400;
const CHIPS_AT_MS = 450;
const CHIPS_IN_MS = 300;
const FADE_OUT_MS = 180;
/** The text changes when the old one is gone: the fade starts up to two frames after it is asked for. */
const SWAP_AT_MS = FADE_OUT_MS + 34;
const SLIDE_MS = 300;
const SLIDE_EASE = 'cubic-bezier(.2,.8,.2,1)';
/** Below this width the chips use 12.5 px (README §배치 5). */
const NARROW_W = 360;
const UI_TEXT = '브리프 읽기 →0123456789월일화수목금토요카톡';
/** The column's own top and bottom padding (watch-home.css .mf-home-col). */
const COL_PAD_TOP = 4;
const COL_PAD_BOTTOM = 12;
/** A sideways swipe over the domain row, headline and buttons (design v9 version 7): this long
 * (px) changes the domain; a move over SIDE_MOVED_PX drops the click that ends it for SIDE_CLICK_MS. */
const SIDE_SWIPE_PX = 24;
const SIDE_MOVED_PX = 10;
const SIDE_CLICK_MS = 400;
/** The design's headline spacing (v9, 2026-12-03). */
const HEADLINE_TRACK_EM = -0.035;
const HEADLINE_LINE_HEIGHT = 1.24;

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function cellsOf(p: WatchHomeProps): string[] {
  return p.chips.map((c) => c.cell);
}

export function WatchHome(p: WatchHomeProps): JSX.Element {
  const [sel, setSel] = useState(p.initial);
  const [shown, setShown] = useState(p.initial);
  /** One more per text change, so a roll that ends where it began still fades in. */
  const [turn, setTurn] = useState(0);
  const [ready, setReady] = useState(!!p.settled);
  const [acct, setAcct] = useState(false);
  /** The persona menu in the domain row (design v9 2026-12-03). */
  const [menu, setMenu] = useState(false);
  /** One chip row: the half shown, once the reader turned it (null = the chosen domain's). */
  const [half, setHalf] = useState<0 | 1 | null>(null);
  /** The number's large picture is open: the domains under it fade (design v9 version 7). */
  const [heroOpen, setHeroOpen] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  const date = useRef<HTMLButtonElement>(null);
  const meta = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLDivElement>(null);
  const chipsEl = useRef<HTMLDivElement>(null);
  const anims = useRef<Animation[]>([]);
  const busy = useRef(false);
  /** Headline swipes that came during a switch (+1 next, -1 back). */
  const rolls = useRef(0);
  /** Where a touch on the headline began; a swipe is not also a tap. */
  const press = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  /** A sideways swipe over the domain row, headline and buttons (design v9 version 7 hlUp). */
  const side = useRef<{ x: number; y: number } | null>(null);
  const sideAt = useRef(0);
  const entrance = useRef(false);
  const swap = useRef<{ meta: number | null; btn: number | null } | null>(null);
  const timer = useRef<number | null>(null);

  const stop = (): void => {
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
  };
  const animate = (el: Element | null, kf: Keyframe[], o: KeyframeAnimationOptions): void => {
    if (el?.animate) anims.current.push(el.animate(kf, { fill: 'backwards', ...o }));
  };

  /** The headline appears word after word; how long it takes. */
  const settle = (): number => {
    const words = Array.from(head.current?.children ?? []);
    const step = Math.min(WORD_STEP_MS, WORDS_MS / Math.max(1, words.length));
    words.forEach((el, i) =>
      animate(el, [{ opacity: 0 }, { opacity: 1 }], {
        duration: WORD_MS,
        delay: i * step,
        easing: WORD_EASE,
      })
    );
    return Math.max(0, words.length - 1) * step + WORD_MS;
  };

  // fonts first (at most 1.5 s), then the entrance once
  const allHeadlines = Object.values(p.pages)
    .map((x) => x.headline)
    .join(' ');
  const uiText =
    UI_TEXT +
    p.chips.map((c) => c.title).join('') +
    Object.values(p.pages)
      .map((x) => seenDateLabel(x.seenDate))
      .join('');
  useEffect(() => {
    let alive = true;
    ensureHomeFonts();
    if (p.settled) return undefined;
    void waitHomeFonts(allHeadlines, uiText).then((r) => {
      if (!alive) return;
      entrance.current = r === 'ready' && !reducedMotion();
      setReady(true);
    });
    return () => {
      alive = false;
      if (timer.current != null) window.clearTimeout(timer.current);
      anims.current.forEach((a) => a.cancel());
    };
    // the texts of this visit; read once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!ready || !entrance.current) return;
    entrance.current = false;
    stop();
    const whole = settle();
    [date.current, meta.current, btn.current].forEach((el) =>
      animate(el, [{ opacity: 0 }, { opacity: 1 }], {
        duration: REST_IN_MS,
        delay: whole - REST_IN_MS,
        easing: 'ease-out',
      })
    );
    animate(chipsEl.current, [{ opacity: 0 }, { opacity: 1 }], {
      duration: CHIPS_IN_MS,
      delay: CHIPS_AT_MS,
      easing: 'ease-out',
    });
    // settle only touches refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // after the text changed: settle, and slide the domain name and button from where they were
  useLayoutEffect(() => {
    const before = swap.current;
    if (!before) return;
    swap.current = null;
    stop();
    const moved = (el: HTMLElement | null, was: number | null): number =>
      el && was != null ? Math.round(was - el.getBoundingClientRect().top) : 0;
    const far = [moved(meta.current, before.meta), moved(btn.current, before.btn)];
    settle();
    const slide = (el: HTMLElement | null, d: number): void => {
      if (d)
        animate(el, [{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], {
          duration: SLIDE_MS,
          easing: SLIDE_EASE,
        });
    };
    slide(meta.current, far[0]!);
    slide(btn.current, far[1]!);
    busy.current = false;
    // settle only touches refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, turn]);

  // the domain read last (order 2026-11-25 B12): set while another screen covers the home, at once
  const { show } = p;
  const shownFor = useRef(show);
  useEffect(() => {
    if (shownFor.current === show) return;
    shownFor.current = show;
    if (!show || !p.pages[show]) return;
    stop();
    if (timer.current != null) window.clearTimeout(timer.current);
    busy.current = false;
    rolls.current = 0;
    swap.current = null;
    setSel(show);
    setShown(show);
    // only when the domain to show changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const seen = useRef(p.onHeadline);
  seen.current = p.onHeadline;
  const onTop = p.onTop !== false;
  useEffect(() => {
    if (ready && onTop) seen.current?.(shown);
  }, [ready, onTop, shown]);

  const pick = useCallback(
    (cell: string, how: 'chip' | 'headline' = 'chip') => {
      if (busy.current || cell === sel) return;
      if (!p.pages[cell]) {
        p.onOpen(cell);
        return;
      }
      p.onShow?.(cell);
      p.onSwitch?.(sel, cell, how);
      if (reducedMotion() || !ready) {
        stop();
        setSel(cell);
        setShown(cell);
        return;
      }
      busy.current = true;
      // from how it looks now: a headline still fading in does not flash to full first
      const now = head.current ? Number(getComputedStyle(head.current).opacity) : 1;
      head.current?.getAnimations?.().forEach((a) => a.cancel());
      animate(head.current, [{ opacity: now }, { opacity: 0 }], {
        duration: FADE_OUT_MS,
        easing: 'ease-in',
        fill: 'forwards',
      });
      setSel(cell);
      timer.current = window.setTimeout(() => {
        // where they are on the screen: the block is centred, so it moves with the line count
        swap.current = {
          meta: meta.current ? meta.current.getBoundingClientRect().top : null,
          btn: btn.current ? btn.current.getBoundingClientRect().top : null,
        };
        // swipes on the headline meanwhile: the text changes once, to where they lead
        const to =
          (rolls.current !== 0 && nextWithPage(cellsOf(p), p.pages, cell, rolls.current)) || cell;
        rolls.current = 0;
        if (to !== cell) {
          p.onShow?.(to);
          p.onSwitch?.(cell, to, 'headline');
          setSel(to);
        }
        setShown(to);
        setTurn((n) => n + 1);
      }, SWAP_AT_MS);
    },
    // stop/animate only touch refs
    [sel, ready, p]
  );

  /** A swipe on the headline: the next domain with a brief (downwards), or the one before (up). */
  const roll = (steps: 1 | -1): void => {
    if (busy.current) {
      rolls.current += steps;
      return;
    }
    const to = nextWithPage(cellsOf(p), p.pages, sel, steps);
    if (to) pick(to, 'headline');
  };
  const onPressDown = (e: ReactPointerEvent): void => {
    press.current = { x: e.clientX, y: e.clientY };
    swiped.current = false;
  };
  const onPressUp = (e: ReactPointerEvent): void => {
    const from = press.current;
    press.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    // a finger that moved is not a tap, whether or not the move was a swipe
    if (Math.hypot(dx, dy) > HEADLINE_TAP_SLOP_PX) swiped.current = true;
    if (Math.abs(dy) < HEADLINE_SWIPE_PX || Math.abs(dy) <= Math.abs(dx)) return;
    roll(dy > 0 ? 1 : -1);
  };
  const onSideDown = (e: ReactPointerEvent): void => {
    side.current = { x: e.clientX, y: e.clientY };
  };
  const onSideUp = (e: ReactPointerEvent): void => {
    const from = side.current;
    side.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) > SIDE_MOVED_PX) sideAt.current = Date.now();
    // up and down stay the headline's own roll (above)
    if (Math.abs(dx) <= Math.abs(dy)) return;
    if (dx < -SIDE_SWIPE_PX) roll(1);
    else if (dx > SIDE_SWIPE_PX) roll(-1);
  };
  const onSideCancel = (): void => {
    side.current = null;
    sideAt.current = Date.now();
  };
  /** The click that ends a sideways swipe is not a tap. */
  const onSideClick = (e: ReactMouseEvent): void => {
    if (Date.now() - sideAt.current < SIDE_CLICK_MS) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  /** A tap on the headline opens its brief (James 2026-12-02); the end of a swipe does not. */
  const onTapHeadline = (): void => {
    if (swiped.current) {
      swiped.current = false;
      return;
    }
    p.onOpenPage(sel, 'headline');
  };

  const text = p.pages[shown]?.headline ?? '';
  const day = p.pages[sel]?.seenDate ?? '';
  const dims = homeDims(p.frame.width, p.frame.vh, {
    top: p.frame.safeTop + COL_PAD_TOP,
    bottom: p.frame.safeBottom + COL_PAD_BOTTOM,
  });
  const size = {
    fontPx: homeHeadlinePx(text, dims.fsS),
    trackEm: HEADLINE_TRACK_EM,
    lineHeight: HEADLINE_LINE_HEIGHT,
  };
  // the design's size, fixed per length and screen, lines balanced (James 2026-12-04: the design,
  // in place of option B of 2026-12-02 that fitted the size per headline and filled the lines)
  const vis = ready ? 'visible' : 'hidden';
  const skeleton = useSkeleton(ready);
  const persona = p.account?.persona;
  const personaLabel =
    BRIEF_PERSONA_COPY.options.find((o) => o.value === persona?.value)?.label ?? '';
  const selIndex = Math.max(
    0,
    p.chips.findIndex((c) => c.cell === sel)
  );
  const chipPage = half ?? chipHalf(selIndex);
  const savedNow = !!p.isSaved?.(sel);
  const rootStyle = {
    '--w3-safe-top': p.frame.safeTop + 'px',
    '--w3-safe-bottom': p.frame.safeBottom + 'px',
  } as CSSProperties;

  return (
    <div
      className="mf-w3-root mf-home"
      data-testid="mf-home"
      data-ready={ready ? '' : undefined}
      data-narrow={p.frame.width < NARROW_W ? '' : undefined}
      style={rootStyle}
    >
      <div
        className="mf-home-tint"
        data-testid="mf-home-tint"
        data-tint={homeTint(shown)}
        aria-hidden="true"
      />
      <div className="mf-home-col">
        <HomeHead
          account={p.account}
          onAccount={() => setAcct(true)}
          day={day}
          hidden={!ready}
          withDate={false}
        />
        <div style={{ flex: 'none', height: dims.gapT + 'px' }} />
        <div
          className="mf-home-swipe"
          data-testid="mf-home-swipe"
          onPointerDown={onSideDown}
          onPointerUp={onSideUp}
          onPointerCancel={onSideCancel}
          onClickCapture={onSideClick}
        >
          <div
            className="mf-home-block"
            style={{ position: 'relative', minHeight: dims.blockH + 'px' }}
          >
            {skeleton ? <SkeletonLines testId="mf-home-skeleton" /> : null}
            <div className="mf-home-block-in" style={{ visibility: vis }}>
              <div className="mf-home-meta" ref={meta} data-testid="mf-home-meta">
                {persona ? (
                  <div className="mf-home-pd">
                    <button
                      type="button"
                      className="mf-home-pd-btn"
                      data-press="link"
                      data-testid="mf-home-persona"
                      aria-label={'페르소나 바꾸기, 지금 ' + personaLabel}
                      aria-expanded={menu}
                      aria-haspopup="menu"
                      onClick={() => setMenu((v) => !v)}
                    >
                      <span className="mf-home-pd-av">
                        <PersonaFigure persona={persona.value} />
                      </span>
                      <svg
                        className="mf-home-pd-chev"
                        data-open={menu ? '' : undefined}
                        width="10"
                        height="10"
                        viewBox="0 0 10 10"
                        aria-hidden="true"
                      >
                        <path d="M2 3.5L5 6.5L8 3.5" />
                      </svg>
                    </button>
                    <div
                      className="mf-home-pd-menu"
                      role="menu"
                      data-testid="mf-home-persona-menu"
                      data-open={menu ? '' : undefined}
                    >
                      {BRIEF_PERSONA_COPY.options.map((o) => {
                        const on = o.value === persona.value;
                        return (
                          <button
                            key={o.value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={on}
                            className="mf-home-pd-item"
                            data-press="row"
                            data-on={on ? '' : undefined}
                            data-testid={'mf-home-persona-' + o.value}
                            disabled={persona.busy}
                            tabIndex={menu ? 0 : -1}
                            onClick={() => {
                              setMenu(false);
                              if (!on) persona.onPick(o.value);
                            }}
                          >
                            <span className="mf-home-pd-item-av">
                              <PersonaFigure persona={o.value} />
                            </span>
                            <span className="mf-home-pd-item-t">{o.label}</span>
                            <span className="mf-home-pd-item-ck" aria-hidden="true">
                              {on ? '✓' : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                <span className="mf-home-meta-k" data-testid="mf-home-domain">
                  {p.chips.find((c) => c.cell === sel)?.title ?? ''}
                </span>
                <button
                  type="button"
                  ref={date}
                  className="mf-home-day"
                  data-press="soft"
                  data-testid="mf-home-past"
                  disabled={!p.onPast}
                  onClick={() => p.onPast?.(sel, day)}
                >
                  <span data-testid="mf-home-seen">{seenDateLabel(day)}</span>
                </button>
              </div>
              <div
                className="mf-home-roll"
                data-testid="mf-home-roll"
                data-press="head"
                role="link"
                onPointerDown={onPressDown}
                onPointerUp={onPressUp}
                onPointerCancel={() => (press.current = null)}
                onClick={onTapHeadline}
              >
                <h1
                  ref={head}
                  className="mf-home-headline"
                  data-testid="mf-home-headline"
                  style={{
                    fontSize: size.fontPx + 'px',
                    letterSpacing: size.trackEm + 'em',
                    lineHeight: size.lineHeight,
                  }}
                >
                  {text.split(' ').map((word, i) => (
                    <Fragment key={i}>
                      {i > 0 ? ' ' : null}
                      <span>{word}</span>
                    </Fragment>
                  ))}
                </h1>
              </div>
            </div>
          </div>
          <div
            className="mf-home-cta"
            ref={btn}
            style={{ marginTop: dims.ctaM + 'px', height: dims.ctaH + 'px', visibility: vis }}
          >
            <button
              type="button"
              className="mf-home-btn"
              data-press="link"
              data-testid="mf-home-enter"
              data-target="page"
              onClick={() => p.onOpenPage(sel)}
            >
              <span>{HOME_BUTTON_LABEL}</span>
              <span className="mf-home-arrow" aria-hidden="true">
                →
              </span>
            </button>
            {p.onKakao ? (
              <>
                <span className="mf-home-cta-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="mf-home-kakao"
                  data-press="link"
                  data-testid="mf-home-kakao"
                  aria-label="카톡 보내기"
                  onClick={() => p.onKakao?.(sel)}
                >
                  <svg width="27" height="27" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 4.5c-4.7 0-8.5 3-8.5 6.8 0 2.4 1.5 4.5 3.9 5.7l-.8 3 3.4-2.1c.65.13 1.3.2 2 .2 4.7 0 8.5-3 8.5-6.8S16.7 4.5 12 4.5Z" />
                  </svg>
                  <span>카톡</span>
                </button>
              </>
            ) : null}
            {p.onSave ? (
              <button
                type="button"
                className="mf-home-save"
                data-press="icon"
                data-testid="mf-home-save"
                data-on={savedNow ? '' : undefined}
                aria-label={savedNow ? '저장 취소' : '헤드라인 저장'}
                aria-pressed={savedNow}
                onClick={() => p.onSave?.(sel, !savedNow)}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5l-6.5-4.3-6.5 4.3V5A1.5 1.5 0 0 1 7 3.5Z" />
                </svg>
              </button>
            ) : null}
          </div>
        </div>
        <div className="mf-home-gap" />
        {p.evidence ? (
          <HomeSourceFigure
            briefKey={shown + '|' + (p.pages[shown]?.seenDate ?? '')}
            seen={p.seen?.[shown]}
            evidence={p.evidence[shown] ?? []}
            hidden={!ready}
            height={dims.figH}
            heroH={dims.heroH}
            heroUp={dims.up}
            onPick={(v) => p.onEvidence?.(shown, v)}
            onOpen={setHeroOpen}
          />
        ) : null}
        <div className="mf-home-gap" />
        <div
          className="mf-home-chips"
          ref={chipsEl}
          data-rows={dims.chipRows}
          data-away={heroOpen ? '' : undefined}
          style={{ visibility: vis }}
        >
          <div className="mf-home-chips-view">
            <div
              className="mf-home-chips-track"
              style={{
                transform: dims.chipRows === 1 && chipPage === 1 ? 'translateX(-50%)' : 'none',
              }}
            >
              {p.chips.map((c) => (
                <button
                  key={c.cell}
                  type="button"
                  className="mf-home-chip"
                  data-press="link"
                  data-testid="mf-home-chip"
                  data-on={c.cell === sel ? '' : undefined}
                  data-page={p.pages[c.cell] ? '' : undefined}
                  style={{ height: dims.chipH + 'px' }}
                  onClick={() => pick(c.cell)}
                >
                  <span>{c.title}</span>
                </button>
              ))}
            </div>
          </div>
          {dims.chipRows === 1 ? (
            <button
              type="button"
              className="mf-home-chips-more"
              data-press="icon"
              data-testid="mf-home-chips-more"
              aria-label="다른 분야 보기"
              data-turned={chipPage === 1 ? '' : undefined}
              style={{ height: dims.chipH + 'px' }}
              onClick={() => setHalf(chipPage === 1 ? 0 : 1)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M5 2.5L9.5 7L5 11.5" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>
      {menu ? (
        <div
          className="mf-home-pd-away"
          data-testid="mf-home-persona-away"
          onClick={() => setMenu(false)}
        />
      ) : null}
      {acct && p.account ? (
        <AccountSheet
          account={p.account}
          where={{ screen: 'home', cell: sel, date: p.pages[sel]?.seenDate }}
          onClose={() => setAcct(false)}
        />
      ) : null}
    </div>
  );
}

export interface WatchHomeEmptyProps {
  frame: Frame & { width: number };
  account?: R3AccountView;
  /** Today ('YYYY-MM-DD', the server's): the head's date. */
  today: string;
  /** The existing empty-state text, unchanged. */
  message: string;
}

/**
 * No readable brief at all (every page hidden, or none published yet): the home's own layout (top
 * bar, date, type and tokens) with the empty-state text in the headline's place. No button, no past
 * briefs behind the date and no chips: there is nothing to open (decision 2026-11-24 usability test).
 */
export function WatchHomeEmpty(p: WatchHomeEmptyProps): JSX.Element {
  const [acct, setAcct] = useState(false);
  useEffect(() => ensureHomeFonts(), []);
  const size = headlineSize(p.frame.width, p.message);
  const rootStyle = {
    '--w3-safe-top': p.frame.safeTop + 'px',
    '--w3-safe-bottom': p.frame.safeBottom + 'px',
  } as CSSProperties;
  return (
    <div
      className="mf-w3-root mf-home"
      data-testid="mf-home"
      data-empty=""
      data-ready=""
      data-narrow={p.frame.width < NARROW_W ? '' : undefined}
      style={rootStyle}
    >
      <div className="mf-home-col">
        <HomeHead account={p.account} onAccount={() => setAcct(true)} day={p.today} />
        <div className="mf-home-gap-top" />
        <div className="mf-home-block">
          <h1
            className="mf-home-headline"
            data-testid="mf-home-empty"
            style={{
              fontSize: size.fontPx + 'px',
              letterSpacing: size.trackEm + 'em',
              lineHeight: size.lineHeight,
            }}
          >
            {p.message}
          </h1>
        </div>
        <div className="mf-home-gap-bottom" />
      </div>
      {acct && p.account ? (
        <AccountSheet
          account={p.account}
          where={{ screen: 'empty' }}
          onClose={() => setAcct(false)}
        />
      ) : null}
    </div>
  );
}
