import {
  Fragment,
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
import { HomeThumbs, type HomeThumbsHandle } from '@/features/morning-feed/HomeThumbs';
import { homeHeadlinePx, homeV12Dims } from '@/features/morning-feed/home-layout-model';
import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { secondLabel } from '@/features/morning-feed/home-source-model';
import { youtubeThumbHd } from '@/features/morning-feed/feed-format';
import { thumbnailImgHandlers } from '@/shared/lib/image-utils';
import {
  headlineSize,
  HOME_BUTTON_LABEL,
  homeTint,
  neighbourWithPage,
  seenDateLabel,
} from '@/features/morning-feed/watch-home-model';
import type { Frame } from '@/features/morning-feed/watch-r3-layout';
import { AccountSheet, type R3AccountView } from '@/features/morning-feed/watch-r3-screens';
import { SkeletonLines } from '@/features/morning-feed/SkeletonLines';
import { useSkeleton } from '@/features/morning-feed/use-skeleton';
import './watch-home.css';

/*
 * Daily home, design "Insighta Home Concept v12" 12a (2026-12-05): the wordmark and the shown
 * brief's date (it opens the past briefs) at the top, the domain chips in one scrolling row under
 * it with a page arrow at each end, then the newest headline of the chosen domain with
 * "브리프 읽기", 카톡 and the bookmark, and one evidence thumbnail of that brief (HomeThumbs). The
 * app's menu (home, article, video, profile) is below the home, drawn by the app (AppNav).
 *
 * Moving between domains (v12 pgDrag): the headline, the buttons and the thumbnail are one page;
 * swiping it up brings the next domain's page up after it, down the one before; it follows the
 * finger and goes on past a third of its height or with a quick flick, else it comes back; past
 * the first or last domain it gives a little. A chip moves to its domain the same way (the pages
 * between are skipped). A sideways swipe on the thumbnail moves through the brief's videos. A tap
 * on the headline or the button opens the brief, on the thumbnail the video.
 *
 * Kept from the app (James 2026-12-04 "기존 사용중인 ux 는 유지"): the ground carries the domain's
 * colour (1 s), and the first headline settles word after word (700 ms each, opacity only) once the
 * fonts are in (at most 1.5 s), the rest fading in with its last 400 ms. Reduced motion: no motion;
 * a swipe moves at its end.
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
  /** Today ('YYYY-MM-DD'): the date of an older brief says how many days ago. */
  today?: string;
  /** A domain was chosen. */
  onShow?: (cell: string) => void;
  /** A later home of the same visit: its fonts are in, so it is drawn at once, without entrance. */
  settled?: boolean;
  /** The domain whose headline to show from now on (the one read last); changed while covered. */
  show?: string;
  /** This home is the screen on top (its headline is seen). */
  onTop?: boolean;
  /** A headline is on screen. */
  onHeadline?: (cell: string) => void;
  /** The domain was changed, with a chip or by swiping the page. */
  onSwitch?: (from: string, to: string, how: 'chip' | 'headline') => void;
  /** The evidence videos of each domain's shown brief, as far as they are read. */
  evidence?: Record<string, HomeEvidence[]>;
  /** Kept for the callers: the count of videos a brief was made from (not drawn in v12). */
  seen?: Record<string, number>;
  /** A thumbnail was tapped: that video's screen. */
  onEvidence?: (cell: string, video: HomeEvidence) => void;
  /** The shown domain and thumbnail changed (the app menu's article and video go there). */
  onFocus?: (cell: string, video?: HomeEvidence) => void;
  /** The 카톡 button: send the shown brief to KakaoTalk (absent = no button). */
  onKakao?: (cell: string) => void;
  /** The bookmark: whether the domain's shown headline is saved. */
  isSaved?: (cell: string) => boolean;
  /** The bookmark was tapped: save (true) or unsave (absent = no bookmark). */
  onSave?: (cell: string, to: boolean) => void;
}

/** One word of the headline. */
const WORD_MS = 700;
const WORD_EASE = 'cubic-bezier(.4,0,.2,1)';
/** From one word to the next; all the words have begun within WORDS_MS. */
const WORD_STEP_MS = 40;
const WORDS_MS = 400;
/** The date, the chips, the buttons and the thumbnail: the headline's last part. */
const REST_IN_MS = 400;
/** Below this width the chips use 12.5 px (README §배치 5). */
const NARROW_W = 360;
const UI_TEXT = '브리프 읽기 →0123456789월일화수목금토요카톡/·';
/** The column's own top and bottom padding (watch-home.css .mf-home-col). */
const COL_PAD_TOP = 4;
const COL_PAD_BOTTOM = 12;
/** The app menu's height (AppNav, --h12-nav): the v12 column ends on it. */
const V12_NAV_H = 52;
/** The design's headline spacing (v9, 2026-12-03). */
const HEADLINE_TRACK_EM = -0.035;
const HEADLINE_LINE_HEIGHT = 1.24;
/** A finger that moved this far is a swipe, not a tap (px). */
const DRAG_SLOP_PX = 8;
/** A swipe goes on past this far (px; page, thumbnail), or past FLICK_PX at FLICK_V px/ms. */
const PAGE_GO_PX = 80;
const THUMB_GO_PX = 60;
const FLICK_PX = 24;
const FLICK_V = 0.5;
/** Without motion a swipe this long moves at its end. */
const STILL_STEP_PX = 28;
/** Past the first or last domain the page follows the finger this much. */
const EDGE_GIVE = 0.28;
const PAGE_MS = 340;
const PAGE_EASE = 'cubic-bezier(.2,.8,.2,1)';
/** The click that ends a swipe is dropped for this long. */
const SWIPE_CLICK_MS = 400;
/** The chip row's arrows move it by this share of its width; it scrolls in this long. */
const CHIP_PAGE_SHARE = 0.8;
const CHIP_SCROLL_MS = 300;
/** An arrow with nothing more on its side is drawn this faint. */
const CHIP_EDGE_FAINT = 0.25;

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function cellsOf(p: WatchHomeProps): string[] {
  return p.chips.map((c) => c.cell);
}

interface Drag {
  x: number;
  y: number;
  t: number;
  id: number;
  el: HTMLElement;
  on: boolean;
  /** 'page' up/down, 'thumb' sideways on the thumbnail. */
  kind: 'page' | 'thumb' | null;
  inThumbs: boolean;
  still: boolean;
  dx: number;
  dy: number;
  /** The page's direction (+1 next) and whether there is a page that way. */
  dir: 1 | -1;
  edge: boolean;
  height: number;
}

export function WatchHome(p: WatchHomeProps): JSX.Element {
  const [sel, setSel] = useState(p.initial);
  const [ready, setReady] = useState(!!p.settled);
  /** A chip's domain further than the next one: shown in the neighbour's place while it slides. */
  const [jump, setJump] = useState<string | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const date = useRef<HTMLSpanElement>(null);
  const restEls = useRef<Array<HTMLElement | null>>([]);
  const pageEl = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const thumbsBox = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HomeThumbsHandle>(null);
  const chipView = useRef<HTMLDivElement>(null);
  const prevArrow = useRef<HTMLButtonElement>(null);
  const nextArrow = useRef<HTMLButtonElement>(null);
  const chipRaf = useRef(0);
  const anims = useRef<Animation[]>([]);
  const busy = useRef(false);
  const drag = useRef<Drag | null>(null);
  const swipedAt = useRef(0);
  const entrance = useRef(false);
  const pendingJump = useRef<{ to: string; dir: 1 | -1 } | null>(null);
  /** A page swipe ended: the track is put back when the new domain is drawn. */
  const settle = useRef(false);

  const animate = (el: Element | null, kf: Keyframe[], o: KeyframeAnimationOptions): void => {
    if (el?.animate) anims.current.push(el.animate(kf, { fill: 'backwards', ...o }));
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
    const running = anims;
    const chip = chipRaf;
    return () => {
      alive = false;
      running.current.forEach((a) => a.cancel());
      cancelAnimationFrame(chip.current);
    };
    // the texts of this visit; read once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the entrance: the headline word after word, the rest in its last part
  useLayoutEffect(() => {
    if (!ready || !entrance.current) return;
    entrance.current = false;
    const words = Array.from(head.current?.children ?? []);
    const step = Math.min(WORD_STEP_MS, WORDS_MS / Math.max(1, words.length));
    words.forEach((el, i) =>
      animate(el, [{ opacity: 0 }, { opacity: 1 }], {
        duration: WORD_MS,
        delay: i * step,
        easing: WORD_EASE,
      })
    );
    const whole = Math.max(0, words.length - 1) * step + WORD_MS;
    [date.current, ...restEls.current].forEach((el) =>
      animate(el, [{ opacity: 0 }, { opacity: 1 }], {
        duration: REST_IN_MS,
        delay: whole - REST_IN_MS,
        easing: 'ease-out',
      })
    );
  }, [ready]);

  // the domain read last (order 2026-11-25 B12): set while another screen covers the home, at once
  const { show } = p;
  const shownFor = useRef(show);
  useEffect(() => {
    if (shownFor.current === show) return;
    shownFor.current = show;
    if (!show || !p.pages[show]) return;
    busy.current = false;
    setJump(null);
    setSel(show);
    // only when the domain to show changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const seenRef = useRef(p.onHeadline);
  seenRef.current = p.onHeadline;
  const focusRef = useRef(p.onFocus);
  focusRef.current = p.onFocus;
  const onTop = p.onTop !== false;
  useEffect(() => {
    if (ready && onTop) seenRef.current?.(sel);
  }, [ready, onTop, sel]);
  // a new domain starts at its first video (HomeThumbs reports the later ones)
  useEffect(() => {
    focusRef.current?.(sel, p.evidence?.[sel]?.[0]);
    // only when the domain changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  /** The arrows are faint where the row has nothing more. */
  const chipEdges = (): void => {
    const el = chipView.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (prevArrow.current)
      prevArrow.current.style.opacity = String(el.scrollLeft > 2 ? 1 : CHIP_EDGE_FAINT);
    if (nextArrow.current)
      nextArrow.current.style.opacity = String(el.scrollLeft < max - 2 ? 1 : CHIP_EDGE_FAINT);
  };
  const chipScroll = (to: number): void => {
    const el = chipView.current;
    if (!el) return;
    const end = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, to));
    const from = el.scrollLeft;
    cancelAnimationFrame(chipRaf.current);
    if (reducedMotion() || Math.abs(end - from) < 1 || typeof performance === 'undefined') {
      el.scrollLeft = end;
      chipEdges();
      return;
    }
    const t0 = performance.now();
    const stepFn = (now: number): void => {
      const u = Math.min(1, (now - t0) / CHIP_SCROLL_MS);
      el.scrollLeft = from + (end - from) * (1 - Math.pow(1 - u, 3));
      if (u < 1) chipRaf.current = requestAnimationFrame(stepFn);
      else chipEdges();
    };
    chipRaf.current = requestAnimationFrame(stepFn);
  };
  /** The chosen chip in the middle of the row. */
  const chipCentre = (cell: string): void => {
    const el = chipView.current;
    const i = cellsOf(p).indexOf(cell);
    const b = el?.querySelectorAll('button')[i];
    if (!el || !b) return;
    chipScroll(b.offsetLeft - el.offsetLeft - (el.clientWidth - b.offsetWidth) / 2);
  };
  useEffect(() => {
    chipCentre(sel);
    // the row follows the chosen domain
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, ready]);

  /** The page moved on: the new domain is the shown one, the track back in place. */
  const commit = (to: string, how: 'chip' | 'headline'): void => {
    const from = sel;
    p.onShow?.(to);
    p.onSwitch?.(from, to, how);
    setSel(to);
    setJump(null);
    // the track goes back in the same frame the new domain is drawn (useLayoutEffect below): a
    // frame between them showed the page after the new one (James 2026-12-06: 꾸뻑거림)
    settle.current = true;
  };
  useLayoutEffect(() => {
    if (!settle.current) return;
    settle.current = false;
    const t = track.current;
    if (t) {
      t.style.transition = 'none';
      t.style.transform = '';
    }
    busy.current = false;
  }, [sel, jump]);

  /** The page slides away one way (+1 up to the next) and the domain `to` is shown. */
  const slideTo = (to: string, dir: 1 | -1, how: 'chip' | 'headline'): void => {
    const t = track.current;
    const h = pageEl.current?.clientHeight ?? 0;
    if (!t || !h || reducedMotion() || !ready) {
      commit(to, how);
      return;
    }
    busy.current = true;
    t.style.transition = 'transform ' + PAGE_MS + 'ms ' + PAGE_EASE;
    t.style.transform = 'translateY(' + -dir * h + 'px)';
    window.setTimeout(() => commit(to, how), PAGE_MS + 10);
  };

  // a chip further than the next domain: its page is drawn in the neighbour's place, then it slides
  useLayoutEffect(() => {
    const j = pendingJump.current;
    if (!j || jump !== j.to) return;
    pendingJump.current = null;
    void track.current?.offsetWidth;
    slideTo(j.to, j.dir, 'chip');
    // slideTo only touches refs and state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump]);

  const pickChip = (cell: string): void => {
    if (busy.current || cell === sel) return;
    if (!p.pages[cell]) {
      p.onOpen(cell);
      return;
    }
    const cells = cellsOf(p);
    const dir: 1 | -1 = cells.indexOf(cell) > cells.indexOf(sel) ? 1 : -1;
    chipCentre(cell);
    if (neighbourWithPage(cells, p.pages, sel, dir) === cell || reducedMotion() || !ready) {
      slideTo(cell, dir, 'chip');
      return;
    }
    busy.current = true;
    pendingJump.current = { to: cell, dir };
    setJump(cell);
  };

  // ---- the page's gestures: up/down = domains, sideways on the thumbnail = its videos ----
  const onDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
      id: e.pointerId,
      el: e.currentTarget,
      on: false,
      kind: null,
      inThumbs: !!thumbsBox.current?.contains(e.target as Node),
      // before the fonts are in nothing moves yet: a swipe moves at its end
      still: reducedMotion() || !ready,
      dx: 0,
      dy: 0,
      dir: 1,
      edge: false,
      height: 0,
    };
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.on) {
      if (Math.hypot(dx, dy) < DRAG_SLOP_PX) return;
      if (busy.current) {
        drag.current = null;
        return;
      }
      g.kind = Math.abs(dy) >= Math.abs(dx) ? 'page' : 'thumb';
      if (g.kind === 'thumb' && !(g.inThumbs && thumbs.current?.canSwipe())) {
        drag.current = null;
        return;
      }
      g.on = true;
      if (!g.still) {
        try {
          g.el.setPointerCapture(g.id);
        } catch {
          /* the pointer is already gone */
        }
        if (g.kind === 'thumb') thumbs.current?.start();
        else {
          g.height = pageEl.current?.clientHeight ?? 0;
          if (track.current) track.current.style.transition = 'none';
        }
      }
    }
    g.dx = dx;
    g.dy = dy;
    if (g.still) return;
    if (g.kind === 'thumb') {
      thumbs.current?.drag(dx);
      return;
    }
    g.dir = dy < 0 ? 1 : -1;
    g.edge = !neighbourWithPage(cellsOf(p), p.pages, sel, g.dir);
    const y = g.edge ? dy * EDGE_GIVE : Math.max(-g.height, Math.min(g.height, dy));
    if (track.current) track.current.style.transform = 'translateY(' + y.toFixed(1) + 'px)';
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const g = drag.current;
    drag.current = null;
    if (!g || !g.on) return;
    swipedAt.current = Date.now();
    const raw = g.kind === 'page' ? g.dy : g.dx;
    const far = Math.abs(raw);
    const fast = far > FLICK_PX && far / Math.max(1, e.timeStamp - g.t) > FLICK_V;
    if (g.kind === 'thumb') {
      if (g.still) {
        if (far > STILL_STEP_PX) {
          thumbs.current?.start();
          thumbs.current?.drag(raw);
          thumbs.current?.end(true);
        }
      } else thumbs.current?.end(far > THUMB_GO_PX || fast);
      return;
    }
    const dir: 1 | -1 = raw < 0 ? 1 : -1;
    const to = neighbourWithPage(cellsOf(p), p.pages, sel, dir);
    if (g.still) {
      if (far > STILL_STEP_PX && to) commit(to, 'headline');
      return;
    }
    if (to && (far > PAGE_GO_PX || fast)) {
      chipCentre(to);
      slideTo(to, dir, 'headline');
      return;
    }
    const t = track.current;
    if (!t) return;
    busy.current = true;
    t.style.transition = 'transform ' + PAGE_MS + 'ms ' + PAGE_EASE;
    t.style.transform = 'translateY(0px)';
    window.setTimeout(() => {
      t.style.transition = 'none';
      t.style.transform = '';
      busy.current = false;
    }, PAGE_MS + 10);
  };
  const onCancel = (): void => {
    const g = drag.current;
    drag.current = null;
    if (!g || !g.on || g.still) return;
    swipedAt.current = Date.now();
    if (g.kind === 'thumb') thumbs.current?.end(false);
    else if (track.current) {
      track.current.style.transition = 'transform ' + PAGE_MS + 'ms ' + PAGE_EASE;
      track.current.style.transform = 'translateY(0px)';
    }
  };
  /** The click that ends a swipe is not a tap. */
  const onClickCapture = (e: ReactMouseEvent): void => {
    if (Date.now() - swipedAt.current < SWIPE_CLICK_MS) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const day = p.pages[sel]?.seenDate ?? '';
  const dims = homeV12Dims(p.frame.width, p.frame.vh, {
    top: p.frame.safeTop + COL_PAD_TOP,
    bottom: p.frame.safeBottom + V12_NAV_H,
  });
  const vis = ready ? 'visible' : 'hidden';
  const skeleton = useSkeleton(ready);
  const savedNow = !!p.isSaved?.(sel);
  const cells = cellsOf(p);
  const ghostOf = (dir: 1 | -1): string | null =>
    jump && (cells.indexOf(jump) > cells.indexOf(sel) ? 1 : -1) === dir
      ? jump
      : neighbourWithPage(cells, p.pages, sel, dir);
  const rootStyle = {
    '--w3-safe-top': p.frame.safeTop + 'px',
    '--w3-safe-bottom': p.frame.safeBottom + 'px',
  } as CSSProperties;
  restEls.current = [];
  const keepRest = (el: HTMLElement | null): void => {
    restEls.current.push(el);
  };

  /** One domain's page: live (the shown one) or a still copy beside it while the page slides. */
  const pageOf = (cell: string, live: boolean): JSX.Element => {
    const text = p.pages[cell]?.headline ?? '';
    const ev = p.evidence?.[cell] ?? [];
    const first = ev[0];
    const fontSize = homeHeadlinePx(text, dims.fsS) + 'px';
    const headStyle = {
      fontSize,
      letterSpacing: HEADLINE_TRACK_EM + 'em',
      lineHeight: HEADLINE_LINE_HEIGHT,
    };
    return (
      <>
        <div className="mf-home-block" style={{ marginTop: dims.headGap + 'px' }}>
          {live ? (
            <>
              {skeleton ? <SkeletonLines testId="mf-home-skeleton" /> : null}
              <div
                className="mf-home-roll"
                data-testid="mf-home-roll"
                data-press="head"
                role="link"
                style={{ visibility: vis }}
                onClick={() => p.onOpenPage(sel, 'headline')}
              >
                <h1
                  ref={head}
                  className="mf-home-headline"
                  data-testid="mf-home-headline"
                  style={headStyle}
                >
                  {text.split(' ').map((word, i) => (
                    <Fragment key={i}>
                      {i > 0 ? ' ' : null}
                      <span>{word}</span>
                    </Fragment>
                  ))}
                </h1>
              </div>
            </>
          ) : (
            <div className="mf-home-roll">
              <h1 className="mf-home-headline" style={headStyle}>
                {text}
              </h1>
            </div>
          )}
        </div>
        <div
          className="mf-home-cta"
          ref={live ? keepRest : undefined}
          style={{ marginTop: dims.ctaGap + 'px', height: dims.ctaH + 'px', visibility: vis }}
        >
          {live ? (
            <button
              type="button"
              className="mf-home-btn"
              data-press="pill"
              data-testid="mf-home-enter"
              data-target="page"
              onClick={() => p.onOpenPage(sel)}
            >
              <span>{HOME_BUTTON_LABEL}</span>
              <ArrowIcon />
            </button>
          ) : (
            <span className="mf-home-btn">
              <span>{HOME_BUTTON_LABEL}</span>
              <ArrowIcon />
            </span>
          )}
          <span className="mf-home-cta-fill" />
          {p.onKakao ? (
            live ? (
              <button
                type="button"
                className="mf-home-kakao"
                data-press="link"
                data-testid="mf-home-kakao"
                aria-label="카톡 보내기"
                onClick={() => p.onKakao?.(sel)}
              >
                <KakaoIcon />
                <span>카톡</span>
              </button>
            ) : (
              <span className="mf-home-kakao">
                <KakaoIcon />
                <span>카톡</span>
              </span>
            )
          ) : null}
          {p.onSave ? (
            live ? (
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
                <SaveIcon />
              </button>
            ) : (
              <span className="mf-home-save" data-on={p.isSaved?.(cell) ? '' : undefined}>
                <SaveIcon />
              </span>
            )
          ) : null}
        </div>
        <div className="mf-home-gap" style={{ minHeight: dims.thumbGap + 'px' }} />
        {p.evidence ? (
          live ? (
            <div ref={thumbsBox} className="mf-home-thumbs-box">
              <div ref={keepRest}>
                <HomeThumbs
                  ref={thumbs}
                  briefKey={sel + '|' + day}
                  evidence={ev}
                  waiting={!(cell in (p.evidence ?? {}))}
                  heroW={dims.heroW}
                  heroH={dims.heroH}
                  figH={dims.figH}
                  captionTop={dims.captionTop}
                  hidden={!ready}
                  onPick={(v) => p.onEvidence?.(sel, v)}
                  onShown={(v) => focusRef.current?.(sel, v)}
                />
              </div>
            </div>
          ) : (
            <div className="mf-home-thumbs" aria-hidden="true">
              <div className="mf-home-thumbs-strip" style={{ height: dims.figH + 'px' }}>
                <div
                  className={first ? 'mf-home-thumb' : 'mf-home-thumb mf-home-thumb-wait'}
                  style={{
                    left: '22px',
                    width: dims.heroW.toFixed(1) + 'px',
                    height: dims.heroH.toFixed(1) + 'px',
                  }}
                >
                  {first ? (
                    <img
                      alt=""
                      draggable={false}
                      src={youtubeThumbHd(first.videoId)}
                      {...thumbnailImgHandlers}
                    />
                  ) : null}
                </div>
                {first ? (
                  <div
                    className="mf-home-thumb-cap"
                    style={{
                      left: '22px',
                      width: dims.heroW.toFixed(1) + 'px',
                      top: dims.captionTop.toFixed(1) + 'px',
                    }}
                  >
                    {first.title}
                  </div>
                ) : null}
              </div>
              <div className="mf-home-thumbs-row">
                <span className="mf-home-thumbs-ch">
                  {!first
                    ? ''
                    : first.t === undefined
                      ? first.channel
                      : first.channel + ' · ' + secondLabel(first.t)}
                </span>
                <span className="mf-home-thumbs-n">{ev.length ? '1 / ' + ev.length : ''}</span>
              </div>
            </div>
          )
        ) : null}
        <div className="mf-home-gap-end" style={{ height: dims.endGap + 'px' }} />
      </>
    );
  };

  const before = ghostOf(-1);
  const after = ghostOf(1);
  return (
    <div
      className="mf-w3-root mf-home"
      data-testid="mf-home"
      data-v12=""
      data-ready={ready ? '' : undefined}
      data-narrow={p.frame.width < NARROW_W ? '' : undefined}
      style={rootStyle}
    >
      <div
        className="mf-home-tint"
        data-testid="mf-home-tint"
        data-tint={homeTint(sel)}
        aria-hidden="true"
      />
      <div className="mf-home-col">
        <HomeHead
          inline
          day={day}
          today={p.today}
          dateRef={date}
          hidden={!ready}
          onDate={p.onPast ? () => p.onPast?.(sel, day) : undefined}
        />
        <div
          className="mf-home-dom"
          ref={keepRest}
          style={{ marginTop: dims.gapT + 'px', visibility: vis }}
        >
          <button
            ref={prevArrow}
            type="button"
            className="mf-home-dom-arrow mf-home-dom-prev"
            data-press="icon"
            data-testid="mf-home-dom-prev"
            aria-label="분야 줄 앞으로"
            onClick={() => {
              const el = chipView.current;
              if (el) chipScroll(el.scrollLeft - el.clientWidth * CHIP_PAGE_SHARE);
            }}
          >
            <ChevronIcon d="M9 2.5L4.5 7L9 11.5" />
          </button>
          <div
            ref={chipView}
            className="mf-home-dom-row"
            data-testid="mf-home-chips"
            onScroll={chipEdges}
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
                aria-pressed={c.cell === sel}
                onClick={() => pickChip(c.cell)}
              >
                <span>{c.title}</span>
              </button>
            ))}
          </div>
          <button
            ref={nextArrow}
            type="button"
            className="mf-home-dom-arrow mf-home-dom-next"
            data-press="icon"
            data-testid="mf-home-dom-next"
            aria-label="분야 줄 뒤로"
            onClick={() => {
              const el = chipView.current;
              if (el) chipScroll(el.scrollLeft + el.clientWidth * CHIP_PAGE_SHARE);
            }}
          >
            <ChevronIcon d="M5 2.5L9.5 7L5 11.5" />
          </button>
        </div>
        <div
          ref={pageEl}
          className="mf-home-page"
          data-testid="mf-home-page"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onClickCapture={onClickCapture}
        >
          <div ref={track} className="mf-home-track">
            {before ? (
              <div className="mf-home-sheet mf-home-ghost" data-at="before" aria-hidden="true">
                {pageOf(before, false)}
              </div>
            ) : null}
            {after ? (
              <div className="mf-home-sheet mf-home-ghost" data-at="after" aria-hidden="true">
                {pageOf(after, false)}
              </div>
            ) : null}
            <div className="mf-home-sheet" data-testid="mf-home-sheet">
              {pageOf(sel, true)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ArrowIcon(): JSX.Element {
  return (
    <svg
      className="mf-home-btn-arrow"
      width="20"
      height="14"
      viewBox="0 0 20 14"
      aria-hidden="true"
    >
      <path d="M1 7h17M12.5 1.5L18 7l-5.5 5.5" />
    </svg>
  );
}

function KakaoIcon(): JSX.Element {
  return (
    <svg width="27" height="27" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4.5c-4.7 0-8.5 3-8.5 6.8 0 2.4 1.5 4.5 3.9 5.7l-.8 3 3.4-2.1c.65.13 1.3.2 2 .2 4.7 0 8.5-3 8.5-6.8S16.7 4.5 12 4.5Z" />
    </svg>
  );
}

function SaveIcon(): JSX.Element {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5l-6.5-4.3-6.5 4.3V5A1.5 1.5 0 0 1 7 3.5Z" />
    </svg>
  );
}

function ChevronIcon({ d }: { d: string }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d={d} />
    </svg>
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
