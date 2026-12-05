import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { flushSync } from 'react-dom';

import type { WatchVerdict, WatchVideo } from '@/features/morning-feed/watch-list';
import { MOTION, prefersReducedMotion } from '@/features/morning-feed/motion-tokens';
import { PageWatch, type PageWatchCards } from '@/features/morning-feed/PageWatch';
import { recordBriefEvent } from '@/features/morning-feed/brief-events';
import {
  citationNear,
  firstCitation,
  usedParts,
  type SentenceSource,
} from '@/features/morning-feed/brief-sentences';
import type { PlayRange } from '@/features/morning-feed/play-range';
import type { SourcePlayerHandle } from '@/features/morning-feed/SourcePlayer';
import {
  SourceSheet,
  type SheetCloseHow,
  type SheetForm,
  type SheetFormHow,
} from '@/features/morning-feed/SourceSheet';
import { appBack, popIsNative, trackEdgeSwipe } from '@/features/morning-feed/use-screen-history';
import {
  WatchPage,
  type OpenFrom,
  type SourceTap,
  type WatchPageProps,
} from '@/features/morning-feed/WatchPage';
import { loadYouTubeApi } from '@/features/morning-feed/youtube-iframe-api';
import { DockPlayer } from '@/features/morning-feed/DockPlayer';
import './page-watch.css';

/*
 * A brief with its videos one tap away (decision 2026-11-14). A sentence opens its sources' sheet
 * under the article (order 2026-11-25 B5-2, SourceSheet), which stays readable; a row of the
 * evidence list, and the sheet's "영상 전체 보기", open the video screen. Either one pushes one
 * history entry (the sheet's entry becomes the video screen's), so the browser's back (and
 * Safari's edge swipe, which is a history back) returns to the article, at the place it was read.
 * Anything that leaves the article puts the sheet away first, so its entry never stays behind.
 * Motion (decision 2026-11-14 "앱처럼 반응", values in motion-tokens.ts): the video screen slides
 * in from the right while the brief moves 30 % left and darkens; going back is exactly the
 * reverse. The browser's own back (button, edge swipe) closes at once, so the screen never moves
 * twice. The back button goes through the history too (appBack), so the history stays one entry
 * deep. The brief stays mounted under the layer (scroll and note kept).
 */

/** What happened in the source sheet, for the usage record. */
export interface SheetUsage {
  kind: 'source_sheet_open' | 'source_sheet_watch' | 'source_sheet_full' | 'source_sheet_close';
  videoId: string;
  value?: string;
}

export interface PageWithWatchProps extends Omit<
  WatchPageProps,
  'onOpenVideo' | 'onOpenSource' | 'source' | 'scrollRef' | 'onLeave'
> {
  loadCards: () => Promise<PageWatchCards | null>;
  sound: boolean;
  onSound: (on: boolean) => void;
  onJudge: (video: WatchVideo, verdict: WatchVerdict, index: number) => void;
  /** A source link or an evidence row was opened (usage count). */
  onEvidence?: (videoId: string, from: OpenFrom) => void;
  /** The source sheet's own usage records. */
  onSheet?: (e: SheetUsage) => void;
  /**
   * Opened from a home thumbnail (James 2026-12-03): once the brief is drawn, the first line
   * citing this video is opened as if tapped, with that video in the player.
   */
  openAt?: string;
  /**
   * Design v12 (2026-12-05): a sentence's video plays in a player docked at the top of the article
   * (DockPlayer) in place of the sheet under it.
   */
  dock?: boolean;
  /** The video screen is the app's (v12): opened here in place of this brief's own layer. */
  onVideo?: (videoId: string, t: number) => void;
  /**
   * Back from the video screen (v12 영상 -> 기사): the line citing the video nearest before `t`,
   * with the player docked at `t`. A new key opens it again.
   */
  cue?: { key: number; videoId: string; t: number } | null;
  /** What the docked player shows (null = none): the app menu's video goes there. */
  onDock?: (d: { videoId: string; position: () => number } | null) => void;
  /** The article is scrolled down (true) or up: the app menu hides and comes back. */
  onScrollDown?: (down: boolean) => void;
  /** Set to this brief's way out: the app menu leaves through it (the player's entry goes first). */
  leaveRef?: { current: ((go: () => void) => void) | null };
}

const shownOf = (s: Sheet): SentenceSource => s.sources[s.at]!;

const WATCH_KEY = 'mfPageWatch';
/** Frames to wait for the brief's sentences when it opens at a cited video. */
const OPEN_AT_TRIES = 60;
/** A docked player's sentence stays this far under the article's top edge (px). */
const DOCK_TOP_CLEAR_PX = 60;
/** ... and this far over the app menu (px; the menu and the line's own space). */
const DOCK_BOTTOM_CLEAR_PX = 80;
/** The article moved this far is a scroll for the app menu (px); under SCROLL_TOP_PX it shows. */
const SCROLL_STEP_PX = 8;
const SCROLL_TOP_PX = 40;
const SHEET_KEY = 'mfSourceSheet';

/** The entry names the screen underneath, so the screens' own history sees no move. */
function layerState(key: string): Record<string, unknown> {
  const s = { ...((window.history.state as Record<string, unknown> | null) ?? {}) };
  delete s[SHEET_KEY];
  delete s[WATCH_KEY];
  return { ...s, [key]: true };
}

type BriefEvent = typeof recordBriefEvent;

interface Sheet {
  /** One per player (a new one after the video screen). */
  id: number;
  /** Changes with every tap. */
  key: number;
  /** Changes with every tap on a sentence: the article moves it above the sheet. */
  tap: number;
  /** The tapped sentence's sources and which one is shown. */
  sources: SentenceSource[];
  at: number;
  from: OpenFrom;
  sid: string;
  /** 'closed': out of the screen, the player kept for the next sentence. */
  form: SheetForm;
  /** Left for the video screen. */
  frozen: boolean;
  /** The second to play from in place of the source's (back from the video screen). */
  t?: number;
}

const isOpen = (s: Sheet | null): s is Sheet => !!s && s.form !== 'closed' && !s.frozen;

export function PageWithWatch({
  loadCards,
  sound,
  onSound,
  onJudge,
  onEvidence,
  onSheet,
  openAt,
  dock = false,
  onVideo,
  cue,
  onDock,
  onScrollDown,
  leaveRef,
  ...page
}: PageWithWatchProps): JSX.Element {
  const [watch, setWatch] = useState<{ videoId: string; t: number; key: number } | null>(null);
  /** 'in' while sliding in, 'out' while sliding back; null at rest. */
  const [phase, setPhase] = useState<'in' | 'out' | null>(null);
  const [sheet, setSheetState] = useState<Sheet | null>(null);
  const [heights, setHeights] = useState({ base: 0, mini: 0 });
  /** The browser's own back closed the sheet: nothing of ours moves. */
  const [still, setStill] = useState(false);
  /** The layer our history entry stands for. */
  const pushed = useRef<'sheet' | 'watch' | null>(null);
  /** Our own back is on its way: an opening waits for it, so its entry is not taken away. */
  const backPending = useRef(false);
  const afterBack = useRef<(() => void) | null>(null);
  const seq = useRef(0);
  const under = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const anims = useRef<Animation[]>([]);
  const player = useRef<SourcePlayerHandle | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  /** The article's scroll position when a layer opened. */
  const kept = useRef<number | null>(null);
  /** The source link a layer was opened from. */
  const cite = useRef<HTMLElement | null>(null);
  const usage = useRef(onSheet);
  usage.current = onSheet;
  const where = { cell: page.page?.domain, seenDate: page.page?.seen_date ?? page.title?.seenDate };
  const event = useRef<BriefEvent>(() => undefined);
  event.current = (kind, data) => recordBriefEvent(kind, { ...where, ...data });

  const sheetRef = useRef<Sheet | null>(null);
  const setSheet = useCallback((s: Sheet | null): void => {
    sheetRef.current = s;
    setSheetState(s);
  }, []);

  /** Slides, then draws the rested state (`rest`) before the animations are removed. */
  const slide = useCallback((dir: 'in' | 'out', rest: () => void): void => {
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
    const { ms, ease, underShift, underDim } = MOTION.push;
    const o: KeyframeAnimationOptions = { duration: ms, easing: ease, fill: 'both' };
    const shift = `translate3d(${-underShift * 100}%,0,0)`;
    const run = (el: HTMLElement | null, kf: Keyframe[]): void => {
      if (el && typeof el.animate === 'function') anims.current.push(el.animate(kf, o));
    };
    const rev = <T,>(a: T[]): T[] => (dir === 'in' ? a : a.slice().reverse());
    if (prefersReducedMotion()) {
      run(layer.current, rev([{ opacity: 0 }, { opacity: 1 }]));
    } else {
      run(
        layer.current,
        rev([{ transform: 'translate3d(100%,0,0)' }, { transform: 'translate3d(0,0,0)' }])
      );
      run(under.current, rev([{ transform: 'translate3d(0,0,0)' }, { transform: shift }]));
      run(dim.current, rev([{ opacity: 0 }, { opacity: underDim }]));
    }
    const list = anims.current;
    void Promise.all(list.map((a) => a.finished.catch(() => undefined))).then(() => {
      // a newer slide or a close took over
      if (anims.current !== list) return;
      // removed first, the leaving video screen would cover the brief again for one frame
      flushSync(rest);
      list.forEach((a) => a.cancel());
    });
  }, []);

  const keepPlace = useCallback((): void => {
    kept.current = scroll.current?.scrollTop ?? null;
  }, []);
  /** Back at the place it was read, also when the browser moved it while it was covered. */
  const restorePlace = useCallback((): void => {
    const el = scroll.current;
    const top = kept.current;
    if (!el || top === null) return;
    const put = (): void => {
      if (el.scrollTop !== top) el.scrollTop = top;
    };
    put();
    // once more after the screen is drawn, unless the reader already moved on
    let touched = false;
    const onTouch = (): void => {
      touched = true;
    };
    el.addEventListener('pointerdown', onTouch, { once: true });
    el.addEventListener('wheel', onTouch, { once: true });
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!touched) put();
        el.removeEventListener('pointerdown', onTouch);
        el.removeEventListener('wheel', onTouch);
      });
    });
  }, []);
  const focusBack = useCallback((): void => {
    cite.current?.focus({ preventScroll: true });
    cite.current = null;
  }, []);

  /** Our own history back for a layer that closes by itself (no popstate handling needed). */
  const dropEntry = useCallback((): void => {
    if (!pushed.current) return;
    pushed.current = null;
    backPending.current = true;
    window.history.back();
  }, []);

  /** The video screen is gone. */
  const closeNow = useCallback(() => {
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
    setPhase(null);
    setWatch(null);
    restorePlace();
    focusBack();
  }, [restorePlace, focusBack]);

  /** The video pauses and the closing is recorded; once per opening. */
  const endSheet = useCallback((how: SheetCloseHow): Sheet | null => {
    const s = sheetRef.current;
    if (!isOpen(s)) return null;
    player.current?.pause();
    const videoId = shownOf(s).video_id;
    usage.current?.({ kind: 'source_sheet_close', videoId, value: how });
    event.current('sheet_close', { sentenceId: s.sid, videoId, value: how });
    return s;
  }, []);

  const closeSheet = useCallback(
    (how: SheetCloseHow): void => {
      const s = endSheet(how);
      if (!s) return;
      keepPlace();
      setStill(how === 'back');
      setSheet({ ...s, form: 'closed' });
      dropEntry();
      restorePlace();
      focusBack();
    },
    [endSheet, setSheet, dropEntry, keepPlace, restorePlace, focusBack]
  );

  /** Puts the sheet away, then goes on (its history entry is dropped first). */
  const leave = useCallback(
    (go: () => void): void => {
      closeSheet('leave');
      // after every listener of that history move: a screen pushed inside it would be popped again
      if (backPending.current) afterBack.current = () => void window.setTimeout(go, 0);
      else go();
    },
    [closeSheet]
  );

  const setForm = useCallback(
    (form: 'base' | 'mini', how: SheetFormHow): void => {
      const s = sheetRef.current;
      if (!isOpen(s) || s.form === form) return;
      if (form === 'mini') player.current?.pause();
      const videoId = shownOf(s).video_id;
      event.current('sheet_form', { sentenceId: s.sid, videoId, value: form + '_' + how });
      setStill(false);
      setSheet({ ...s, form });
    },
    [setSheet]
  );

  useEffect(() => {
    const stopEdge = trackEdgeSwipe();
    const onPop = (e: PopStateEvent): void => {
      if (backPending.current) {
        backPending.current = false;
        const run = afterBack.current;
        afterBack.current = null;
        run?.();
        return;
      }
      const was = pushed.current;
      if (!was) {
        // the browser's forward onto the entry of a layer that is gone: straight back
        const st = e.state as Record<string, unknown> | null;
        if (st?.[SHEET_KEY] || st?.[WATCH_KEY]) {
          backPending.current = true;
          window.history.back();
        }
        return;
      }
      pushed.current = null;
      if (was === 'sheet') {
        popIsNative(e);
        closeSheet('back');
        return;
      }
      if (popIsNative(e)) {
        closeNow();
        return;
      }
      setPhase('out');
      restorePlace();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      stopEdge();
      window.removeEventListener('popstate', onPop);
      // leaving the brief while the layer is open: drop our history entry
      if (pushed.current) {
        pushed.current = null;
        window.history.back();
      }
    };
  }, [closeNow, closeSheet, restorePlace]);

  // the slides run once the layer is drawn
  useLayoutEffect(() => {
    if (phase === 'in') {
      slide('in', () => {
        setPhase((p) => (p === 'in' ? null : p));
        // covered now: the sheet it came from goes
        setStill(true);
        setSheet(null);
      });
    } else if (phase === 'out') {
      slide('out', closeNow);
    }
  }, [phase, slide, setSheet, closeNow]);

  const open = useCallback(
    (videoId: string, t: number, from: OpenFrom): void => {
      if (backPending.current) {
        afterBack.current = () => open(videoId, t, from);
        return;
      }
      if (onVideo) {
        onEvidence?.(videoId, from);
        event.current('video_full', { videoId, value: from });
        leave(() => onVideo(videoId, t));
        return;
      }
      // a list row under the open sheet: the sheet rides away and its entry is the video screen's
      const s = endSheet('list');
      if (s) setSheet({ ...s, frozen: true });
      keepPlace();
      seq.current += 1;
      setWatch({ videoId, t, key: seq.current });
      setPhase('in');
      onEvidence?.(videoId, from);
      event.current('video_full', { videoId, value: from });
      if (pushed.current === 'sheet') window.history.replaceState(layerState(WATCH_KEY), '');
      else if (!pushed.current) window.history.pushState(layerState(WATCH_KEY), '');
      pushed.current = 'watch';
    },
    [onEvidence, keepPlace, endSheet, setSheet, onVideo, leave]
  );
  const close = useCallback(() => {
    if (pushed.current) appBack();
    else closeNow();
  }, [closeNow]);

  const openSource = useCallback(
    (tap: SourceTap): void => {
      if (backPending.current) {
        afterBack.current = () => openSource(tap);
        return;
      }
      const cur = sheetRef.current;
      if (cur?.frozen) return;
      const { sources, sid, from } = tap;
      const first = sources[Math.min(Math.max(0, tap.at ?? 0), sources.length - 1)];
      if (!first) return;
      seq.current += 1;
      const key = seq.current;
      cite.current = tap.el;
      const videoId = first.video_id;
      onEvidence?.(videoId, from);
      event.current('sentence_tap', { sentenceId: sid, videoId, value: from });
      const open = isOpen(cur);
      // the same player: another sentence's video, also from the bar or after the sheet was away
      if (open && cur.form === 'mini') {
        event.current('sheet_form', { sentenceId: sid, videoId, value: 'base_sentence' });
      }
      setStill(false);
      setSheet({
        id: cur?.id ?? key,
        key,
        tap: key,
        sources,
        at: Math.min(Math.max(0, tap.at ?? 0), sources.length - 1),
        from,
        sid,
        form: 'base',
        frozen: false,
      });
      if (open) return;
      usage.current?.({ kind: 'source_sheet_open', videoId, value: from });
      event.current('sheet_open', { sentenceId: sid, videoId, value: from });
      window.history.pushState(layerState(SHEET_KEY), '');
      pushed.current = 'sheet';
    },
    [onEvidence, setSheet]
  );

  // from a home thumbnail: the first line citing the video, as if it was tapped, once the brief
  // is drawn (its sentence elements are there); a brief that cites it nowhere just opens
  const opened = useRef(false);
  const brief = page.page;
  useEffect(() => {
    if (!openAt || opened.current || !brief) return undefined;
    const c = firstCitation(brief, openAt);
    if (!c) {
      opened.current = true;
      return undefined;
    }
    let tries = 0;
    let raf = 0;
    const find = (): void => {
      const el = scroll.current?.querySelector<HTMLElement>('[data-sid="' + c.sentence.id + '"]');
      if (el) {
        opened.current = true;
        openSource({
          sources: c.sentence.sources,
          scope: c.sentence.scope,
          from: c.from,
          sid: c.sentence.id,
          el,
          at: c.at,
        });
        return;
      }
      if ((tries += 1) < OPEN_AT_TRIES) raf = requestAnimationFrame(find);
    };
    raf = requestAnimationFrame(find);
    return () => cancelAnimationFrame(raf);
  }, [openAt, brief, openSource]);

  /** The next or previous source of the same sentence, in the same player. */
  const turn = useCallback(
    (to: number): void => {
      const s = sheetRef.current;
      const next = s?.sources[to];
      if (!isOpen(s) || !next || to === s.at) return;
      seq.current += 1;
      onEvidence?.(next.video_id, s.from);
      setSheet({ ...s, key: seq.current, at: to, t: undefined });
    },
    [onEvidence, setSheet]
  );

  /** 영상 전체 보기: the video screen, from where the sheet's video is. */
  const openFull = useCallback((): void => {
    const s = sheetRef.current;
    if (!isOpen(s)) return;
    const at = player.current?.position() ?? null;
    player.current?.pause();
    if (onVideo) {
      const { video_id: vid, t: t0 } = shownOf(s);
      usage.current?.({ kind: 'source_sheet_full', videoId: vid });
      event.current('video_full', { sentenceId: s.sid, videoId: vid, value: 'sheet' });
      const from = at === null ? (s.t ?? t0) : Math.floor(at);
      leave(() => onVideo(vid, from));
      return;
    }
    keepPlace();
    const { video_id: videoId, t } = shownOf(s);
    usage.current?.({ kind: 'source_sheet_full', videoId });
    event.current('video_full', { sentenceId: s.sid, videoId, value: 'sheet' });
    setSheet({ ...s, frozen: true });
    seq.current += 1;
    setWatch({ videoId, t: at === null ? t : Math.floor(at), key: seq.current });
    setPhase('in');
    // the sheet's entry becomes the video screen's: back returns to the article
    window.history.replaceState(layerState(WATCH_KEY), '');
    pushed.current = 'watch';
  }, [setSheet, keepPlace, onVideo, leave]);

  // back from the video screen (v12): the line citing it nearest before the second, docked there
  const cueDone = useRef<number | null>(null);
  useEffect(() => {
    if (!cue || cueDone.current === cue.key || !brief) return undefined;
    const c = citationNear(brief, cue.videoId, cue.t);
    if (!c) {
      cueDone.current = cue.key;
      return undefined;
    }
    let tries = 0;
    let raf = 0;
    const find = (): void => {
      const el = scroll.current?.querySelector<HTMLElement>('[data-sid="' + c.sentence.id + '"]');
      if (el) {
        cueDone.current = cue.key;
        openSource({
          sources: c.sentence.sources,
          scope: c.sentence.scope,
          from: c.from,
          sid: c.sentence.id,
          el,
          at: c.at,
        });
        // at the video screen's second (a new key: the player plays from there)
        const s = sheetRef.current;
        if (s) {
          seq.current += 1;
          setSheet({ ...s, key: seq.current, t: Math.floor(cue.t) });
        }
        return;
      }
      if ((tries += 1) < OPEN_AT_TRIES) raf = requestAnimationFrame(find);
    };
    raf = requestAnimationFrame(find);
    return () => cancelAnimationFrame(raf);
  }, [cue, brief, openSource, setSheet]);

  // the app menu leaves the brief through `leave`, so the player's history entry goes first
  useEffect(() => {
    if (!leaveRef) return undefined;
    leaveRef.current = leave;
    return () => {
      if (leaveRef.current === leave) leaveRef.current = null;
    };
  }, [leaveRef, leave]);

  // what the docked player shows, for the app menu's video
  const docked = dock && isOpen(sheet) ? sheet : null;
  const dockedVideo = docked ? shownOf(docked).video_id : null;
  const dockedT = docked ? (docked.t ?? shownOf(docked).t) : 0;
  const dockRef = useRef(onDock);
  dockRef.current = onDock;
  useEffect(() => {
    if (!dockRef.current) return;
    if (!dockedVideo) {
      dockRef.current(null);
      return;
    }
    dockRef.current({
      videoId: dockedVideo,
      position: () => Math.floor(player.current?.position() ?? dockedT),
    });
  }, [dockedVideo, dockedT]);
  useEffect(() => () => dockRef.current?.(null), []);

  // the docked sentence in view: under the player, over the app menu
  const dockTap = docked?.tap;
  const dockSid = docked?.sid;
  useEffect(() => {
    if (!dock || dockTap === undefined || !dockSid) return undefined;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        const el = scroll.current;
        const line = el?.querySelector<HTMLElement>('[data-sid="' + dockSid + '"]');
        if (!el || !line) return;
        const view = el.getBoundingClientRect();
        const r = line.getBoundingClientRect();
        const over = r.bottom - (view.bottom - DOCK_BOTTOM_CLEAR_PX);
        if (over > 0) el.scrollTop += over;
        else if (r.top - view.top < DOCK_TOP_CLEAR_PX)
          el.scrollTop = Math.max(0, el.scrollTop + r.top - view.top - DOCK_TOP_CLEAR_PX);
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [dock, dockTap, dockSid]);

  // the app menu hides while the article is read downwards
  const downRef = useRef(onScrollDown);
  downRef.current = onScrollDown;
  useEffect(() => {
    const el = scroll.current;
    if (!el || !downRef.current) return undefined;
    let last = el.scrollTop;
    let down = false;
    const onScroll = (): void => {
      const y = el.scrollTop;
      if (Math.abs(y - last) < SCROLL_STEP_PX) return;
      const next = y > last && y > SCROLL_TOP_PX;
      last = y;
      if (next !== down) {
        down = next;
        downRef.current?.(next);
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      downRef.current?.(false);
    };
  }, [brief]);

  const onWatched = useCallback(
    (videoId: string, seconds: number): void =>
      usage.current?.({ kind: 'source_sheet_watch', videoId, value: String(seconds) }),
    []
  );
  // the sentence the part was played for: after a switch the sheet already shows the next one
  const onRange = useCallback(
    (r: PlayRange, sentenceId: string | undefined): void =>
      event.current('play_range', { ...r, sentenceId, value: 'sheet' }),
    []
  );
  const onFullRange = useCallback(
    (r: PlayRange): void => event.current('play_range', { ...r, value: 'full' }),
    []
  );
  const shown = isOpen(sheet) ? sheet : null;
  const room = shown && !dock ? heights[shown.form === 'mini' ? 'mini' : 'base'] : 0;
  const source = useMemo(
    () => (shown ? { sid: shown.sid, tap: shown.tap, room } : null),
    // the next source of the same sentence is no new place in the text
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown?.sid, shown?.tap, room]
  );
  const target = useMemo(
    () =>
      sheet
        ? {
            videoId: shownOf(sheet).video_id,
            t: sheet.t ?? shownOf(sheet).t,
            key: sheet.key,
            sid: sheet.sid,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet?.key]
  );
  const video = target ? page.page?.videos.find((v) => v.video_id === target.videoId) : undefined;
  const others = useMemo(
    () => page.others.map((o) => ({ ...o, onPick: () => leave(o.onPick) })),
    [page.others, leave]
  );
  const { todayVideos } = page;
  // the IFrame API is there before the first sentence is tapped
  useEffect(() => {
    void loadYouTubeApi().catch(() => undefined);
  }, []);
  const parts = useCallback(
    (videoId: string) => (page.page ? usedParts(page.page, videoId) : []),
    [page.page]
  );

  return (
    <div className="mf-pw-host" data-testid="mf-page-host" data-phase={phase ?? undefined}>
      <div
        ref={under}
        data-dock={dock ? '' : undefined}
        className="mf-pw-under"
        data-covered={watch && !phase ? '' : undefined}
        aria-hidden={watch ? true : undefined}
        style={
          {
            '--src-safe-top': page.frame.safeTop + 'px',
            '--src-safe-bottom': page.frame.safeBottom + 'px',
          } as CSSProperties
        }
      >
        {dock && docked && target ? (
          <div className="mf-pw-dock">
            <DockPlayer
              target={target}
              channel={video?.channel ?? ''}
              title={video?.title ?? ''}
              player={player}
              onFull={openFull}
              onClose={() => closeSheet('button')}
              onWatched={onWatched}
              onRange={onRange}
            />
          </div>
        ) : null}
        <div className="mf-pw-article">
          <WatchPage
            {...page}
            back={{ ...page.back, onBack: () => leave(page.back.onBack) }}
            onPast={() => leave(page.onPast)}
            others={others}
            todayVideos={
              todayVideos && { ...todayVideos, onGo: () => leave(() => todayVideos.onGo()) }
            }
            onOpenVideo={open}
            onOpenSource={openSource}
            onLeave={leave}
            source={source}
            scrollRef={scroll}
          />
        </div>
        {!dock && sheet && target ? (
          <SourceSheet
            key={sheet.id}
            target={target}
            channel={video?.channel ?? ''}
            title={video?.title ?? ''}
            at={sheet.at}
            count={sheet.sources.length}
            onTurn={turn}
            form={sheet.form}
            instant={still}
            frozen={sheet.frozen}
            player={player}
            onForm={setForm}
            onClose={closeSheet}
            onFull={openFull}
            onWatched={onWatched}
            onRange={onRange}
            onHeight={setHeights}
          />
        ) : null}
        <div ref={dim} className="mf-stack-dim" />
      </div>
      {watch ? (
        <div ref={layer} className="mf-pw" data-testid="mf-page-watch-layer">
          <PageWatch
            key={watch.key}
            frame={page.frame}
            goalTitle={page.domainTitle}
            load={loadCards}
            start={{ videoId: watch.videoId, t: watch.t }}
            parts={parts}
            onRange={onFullRange}
            sound={sound}
            onSound={onSound}
            onJudge={onJudge}
            onClose={close}
          />
        </div>
      ) : null}
    </div>
  );
}
