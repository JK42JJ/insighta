import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  fetchHeadlineSaves,
  postBriefFeedback,
  postHeadlineSave,
  postUsageEvent,
  type FeedApiCell,
  type MorningHomePages,
  type MorningPage,
} from '@/features/morning-cards/api';
import {
  briefKey,
  editionFields,
  isRead,
  lineId,
  linesText,
  readMinutes,
  tintOf,
  videoSeconds,
  type EditionField,
  type SavedLine,
} from '@/features/edition/edition-model';
import { EditionArticle, type ArticleEvents } from '@/features/edition/EditionArticle';
import { PersonaForm } from '@/features/edition/EditionPersona';
import { PersonaFace } from '@/features/edition/PersonaFace';
import {
  EndScreen,
  FieldTabs,
  IndexScreen,
  MeBody,
  NavIcon,
  OtherViews,
  PEOPLE_COPY,
  PeopleSheet,
  SavedScreen,
  Sheet,
  TopBar,
  type FieldState,
  type SavedRow,
} from '@/features/edition/EditionScreens';
import { useReadRecord } from '@/features/edition/use-read-record';
import { useSavedLines } from '@/features/edition/use-saved-lines';
import { briefPath, parseBriefAddress } from '@/features/morning-feed/brief-address';
import { createBriefCache, type BriefCache } from '@/features/morning-feed/brief-cache';
import { recordBriefEvent } from '@/features/morning-feed/brief-events';
import type { BriefPersonaView } from '@/features/morning-feed/brief-persona';
import { shareToKakao } from '@/features/morning-feed/kakao-share';
import { SHARE_COPIED, SHARE_FAILED, shareBrief } from '@/features/morning-feed/share-brief';
import { loadThumb, savesData, thumbTier, thumbUrl } from '@/features/morning-feed/thumb-load';
import { useAppShell } from '@/features/morning-feed/use-app-shell';
import { useViewportFitCover } from '@/features/morning-feed/use-watch-frame';
import './edition.css';

/*
 * The edition app (WO-2026-12-18-edition-app; one page per field since the scenarios of
 * 2026-12-19): today's briefs as one edition. Four screens stay mounted under the menu (today,
 * index, saved, profile) and are switched by showing one of them. Today is the fields side by
 * side in one sideways scroller with snap points: each field is a page that starts with its
 * headline and goes on into its text, so nothing is opened and going to the next field is the
 * browser's own scrolling, from any place in a text. Every page keeps its own place. A brief of
 * another day, the edition's end and the persona form slide over the screens.
 */

export interface EditionAppProps {
  cells: FeedApiCell[];
  home: MorningHomePages;
  /** 'YYYY-MM-DD' as the server decided it. */
  today: string;
  account: { name: string; email: string; onLogout: () => void; extra?: ReactNode };
  persona?: BriefPersonaView;
  /** The personas are still being asked for: their room is held, so nothing moves when they come. */
  personaWait?: boolean;
  /** For tests: the briefs' reads. */
  cache?: BriefCache;
  /** The field to open at: after a persona change the reader stays on the field. */
  startCell?: string | null;
  /** Briefs already read for this home, besides home.current. */
  seed?: MorningPage[];
  /** Said once when the app is drawn (what a persona change did). */
  arrived?: string;
  /** The screen of the menu to open at (kept over a persona change). */
  startTab?: EditionTab;
  /** Where the reader is, told as it changes: what a persona change comes back to. */
  onWhere?: (where: EditionWhere) => void;
}

export type EditionTab = 'cover' | 'index' | 'saved';
export interface EditionWhere {
  cell: string | null;
  tab: EditionTab;
}

type Tab = EditionTab;
type Pushed =
  | { kind: 'article'; field: EditionField; startVideo: { videoId: string; t: number } | null }
  | { kind: 'end' }
  | { kind: 'persona' };

const TABS: ReadonlyArray<{ tab: Tab; label: string }> = [
  { tab: 'cover', label: '오늘' },
  { tab: 'index', label: '목차' },
  { tab: 'saved', label: '저장' },
];
/** The pushed screen is taken away this long after it starts to leave (edition.css --ed-move). */
const MOVE_MS = 280;
const TOAST_MS = 2200;
/** The face of the person being changed to, over the pages (px). */
const ARRIVE_FACE_PX = 96;
/** The ground, for the browser's own bars (edition.css --ed-bg, light and dark). */
const EDITION_THEME = '#f6f4ef';
const EDITION_THEME_DARK = '#17181b';

const idle = (fn: () => void): void => {
  const w = window as unknown as { requestIdleCallback?: (f: () => void) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(fn);
  else window.setTimeout(fn, 200);
};

export function EditionApp(p: EditionAppProps): JSX.Element {
  useViewportFitCover();
  useAppShell();
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return undefined;
    const was = meta.content;
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)');
    const set = (): void => {
      meta.content = dark?.matches ? EDITION_THEME_DARK : EDITION_THEME;
    };
    set();
    dark?.addEventListener?.('change', set);
    return () => {
      dark?.removeEventListener?.('change', set);
      meta.content = was;
    };
  }, []);

  const [dark, setDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  );
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!q) return undefined;
    const on = (): void => setDark(q.matches);
    q.addEventListener?.('change', on);
    return () => q.removeEventListener?.('change', on);
  }, []);
  // a persona may name the fields its own way (the server's option.cells): the same places, other names
  const cellNames = p.persona?.options.find((o) => o.value === p.persona?.value)?.cells;
  const fields = useMemo(
    () =>
      editionFields(p.cells, p.home).map((f) =>
        cellNames?.[f.cell] ? { ...f, title: cellNames[f.cell]! } : f
      ),
    [p.cells, p.home, cellNames]
  );
  /** The app's frame: the sheets are drawn in it. */
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const open = useMemo(() => fields.filter((f) => f.date !== null), [fields]);
  const cache = useRef<BriefCache | null>(null);
  if (cache.current === null) {
    cache.current = p.cache ?? createBriefCache();
    if (p.home.current) cache.current.seed(p.home.current);
    for (const page of p.seed ?? []) cache.current.seed(page);
  }

  const [pages, setPages] = useState<Record<string, MorningPage>>(() =>
    Object.fromEntries(
      [
        p.home.current,
        ...(p.seed ?? []),
        // briefs read before the screen was drawn (edition-start) are there at the first paint
        ...p.home.others.map((o) => cache.current!.peek(o.domain, o.seen_date)),
      ]
        .filter((x): x is MorningPage => !!x)
        .map((x) => [briefKey(x.domain, x.seen_date), x])
    )
  );
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const readPage = useCallback((cell: string, date: string): void => {
    const key = briefKey(cell, date);
    cache
      .current!.load(cell, date)
      .then((page) => {
        if (page) setPages((was) => (was[key] === page ? was : { ...was, [key]: page }));
        else setFailed((was) => new Set(was).add(key));
      })
      .catch(() => setFailed((was) => new Set(was).add(key)));
  }, []);
  useEffect(() => {
    for (const f of open) readPage(f.cell, f.date!);
  }, [open, readPage]);

  const { record, markRead } = useReadRecord();
  const [tab, setTab] = useState<Tab>(p.startTab ?? 'cover');
  /** The reader is moving down in a text: the menu gives its room to the text. */
  const [slim, setSlim] = useState(false);
  /** The brief whose video is playing at the top of its page: the top stays away from it. */
  const [docked, setDocked] = useState<string | null>(null);
  // the edition opens at the field it was asked for, or the first field not read yet
  const [at, setAt] = useState(() => {
    const asked = open.findIndex((f) => f.cell === p.startCell);
    if (asked >= 0) return asked;
    return Math.max(
      0,
      open.findIndex((f) => !isRead(record, f.cell, f.date!, f.headline))
    );
  });
  // nothing is drawn before the first cover's brief is here: a cover never fills in under the eye
  const firstKey = useRef(open[at] ? briefKey(open[at]!.cell, open[at]!.date!) : null);
  const ready =
    firstKey.current === null || !!pages[firstKey.current] || failed.has(firstKey.current);
  const atRef = useRef(at);
  const pager = useRef<HTMLDivElement>(null);
  /** The cover to show when the pager is next laid out. */
  const jump = useRef<number | null>(at);
  const how = useRef<'swipe' | 'index' | 'turn' | 'next' | 'saved' | 'link'>('swipe');
  /** The next jump is a move the reader asked for on the cover itself: it is shown as one. */
  const glide = useRef(false);

  const show = useCallback(
    (i: number): void => {
      const from = open[atRef.current];
      const to = open[i];
      if (!to || i === atRef.current) return;
      atRef.current = i;
      setAt(i);
      setSlim(false);
      if (from)
        recordBriefEvent('field_switch', {
          cell: to.cell,
          from: from.cell,
          to: to.cell,
          value: how.current,
        });
      how.current = 'swipe';
    },
    [open]
  );

  useLayoutEffect(() => {
    const el = pager.current;
    if (tab !== 'cover' || !el || jump.current === null) return;
    const left = jump.current * el.clientWidth;
    if (glide.current && el.scrollTo) el.scrollTo({ left, behavior: 'smooth' });
    else el.scrollLeft = left;
    glide.current = false;
    jump.current = null;
  }, [tab, at, ready]);

  useEffect(() => {
    const el = pager.current;
    if (!el) return undefined;
    let frame = 0;
    const read = (): void => {
      frame = 0;
      if (el.clientWidth === 0) return;
      show(Math.round(el.scrollLeft / el.clientWidth));
    };
    const onScroll = (): void => {
      if (!frame) frame = window.requestAnimationFrame(read);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [show, ready]);

  const now = open[at];
  useEffect(() => {
    void postUsageEvent({ kind: 'home_open' });
  }, []);
  const onWhere = useRef(p.onWhere);
  onWhere.current = p.onWhere;
  useEffect(() => {
    onWhere.current?.({ cell: now?.cell ?? null, tab });
  }, [now, tab]);
  useEffect(() => {
    if (now && tab === 'cover')
      recordBriefEvent('headline_view', { cell: now.cell, seenDate: now.date! });
    // one view per cover shown
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now?.cell, tab]);

  // the stills an article shows are read while its cover and the ones next to it are on screen
  useEffect(() => {
    const near = [open[at], open[at + 1], open[at - 1]].filter(Boolean) as EditionField[];
    let on = true;
    idle(() => {
      // the cover has changed or the app is gone: nothing is read for it
      if (!on) return;
      near.forEach((f, k) => {
        const page = pages[briefKey(f.cell, f.date!)];
        if (!page) return;
        for (const v of page.videos) new Image().src = thumbUrl(v.video_id, 'mqdefault');
        const first = page.videos[0];
        // the page on screen and the one a move sideways brings: sharp before it is looked at
        if (k <= 1 && first) {
          const w = Math.min(window.innerWidth, 430);
          const want = thumbTier(w, window.devicePixelRatio || 1, savesData());
          if (want !== 'mqdefault') loadThumb(first.video_id, want, () => undefined, {});
        }
      });
    });
    return () => {
      on = false;
    };
  }, [at, open, pages]);

  /* ---- pushed screens ---- */
  const [pushed, setPushed] = useState<Pushed | null>(null);
  const pushedRef = useRef(pushed);
  pushedRef.current = pushed;
  const [on, setOn] = useState(false);
  const leave = useRef<number | null>(null);
  const push = useCallback((next: Pushed): void => {
    if (leave.current !== null) window.clearTimeout(leave.current);
    leave.current = null;
    setPushed((was) => {
      if (was === null) window.history.pushState({ edition: 1 }, '');
      return next;
    });
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => setOn(true)));
  }, []);
  const pop = useCallback((): void => {
    setOn(false);
    if (leave.current !== null) window.clearTimeout(leave.current);
    leave.current = window.setTimeout(() => {
      leave.current = null;
      setPushed(null);
    }, MOVE_MS);
  }, []);
  /* ---- the sheets (the people, the reader's own things): closed by the way back as well ---- */
  const [sheet, setSheet] = useState<'people' | 'me' | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const openSheet = useCallback((which: 'people' | 'me'): void => {
    if (sheetRef.current === null) window.history.pushState({ edition: 2 }, '');
    setSheet(which);
  }, []);
  const openPeople = useCallback((): void => openSheet('people'), [openSheet]);
  useEffect(() => {
    const onPop = (): void => {
      if (sheetRef.current !== null) setSheet(null);
      else if (pushedRef.current) pop();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [pop]);
  const back = useCallback((): void => window.history.back(), []);

  /** Shows a field of today's edition; `smooth` = as a move the reader sees. */
  const go = useCallback(
    (i: number, via: typeof how.current, smooth: boolean): void => {
      if (!open[i]) return;
      setTab('cover');
      how.current = via;
      glide.current = smooth;
      jump.current = i;
      show(i);
    },
    [open, show]
  );

  /** A brief that is not one of today's fields (a saved one of another day) opens by itself. */
  const openAlone = useCallback(
    (field: EditionField, via: string): void => {
      if (!field.date) return;
      recordBriefEvent('headline_select', { cell: field.cell, seenDate: field.date, value: via });
      void postUsageEvent({ kind: 'brief_open', cell: field.cell, date: field.date });
      readPage(field.cell, field.date);
      push({ kind: 'article', field, startVideo: null });
    },
    [push, readPage]
  );
  /** A brief by its field and day: today's field is shown in its place, any other opens by itself. */
  const openBrief = useCallback(
    (cell: string, date: string, headline: string | null, via: 'saved' | 'link'): void => {
      const i = open.findIndex((f) => f.cell === cell && f.date === date);
      if (i >= 0) return go(i, via, false);
      const known = fields.find((f) => f.cell === cell);
      if (known) openAlone({ ...known, date, headline }, via);
    },
    [fields, go, open, openAlone]
  );

  // an address that names a brief opens it
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current) return;
    linked.current = true;
    const b = parseBriefAddress(window.location.search);
    if (b) openBrief(b.cell, b.date, '', 'link');
  }, [openBrief]);

  /* ---- saved headlines ---- */
  const [saves, setSaves] = useState<Array<{ cell: string; date: string; saved: boolean }>>([]);
  const [savesRead, setSavesRead] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchHeadlineSaves()
      .then((list) => {
        if (!alive) return;
        setSaves(list.map((s) => ({ cell: s.cell, date: s.seen_date, saved: true })));
        setSavesRead(true);
      })
      .catch(() => alive && setSavesRead(true));
    return () => {
      alive = false;
    };
  }, []);
  const isSaved = (f: EditionField): boolean =>
    saves.some((s) => s.cell === f.cell && s.date === f.date && s.saved);
  const save = useCallback((cell: string, date: string, to: boolean): void => {
    setSaves((was) => {
      const had = was.some((s) => s.cell === cell && s.date === date);
      return had
        ? was.map((s) => (s.cell === cell && s.date === date ? { ...s, saved: to } : s))
        : [{ cell, date, saved: to }, ...was];
    });
    recordBriefEvent('headline_save', { cell, seenDate: date, value: to ? 'on' : 'off' });
    postHeadlineSave({ cell, date, on: to }).catch(() =>
      setSaves((was) =>
        was.map((s) => (s.cell === cell && s.date === date ? { ...s, saved: !to } : s))
      )
    );
  }, []);
  // a saved brief of another day: its headline is read when the list is opened
  useEffect(() => {
    if (tab !== 'saved') return;
    for (const s of saves) if (!pages[briefKey(s.cell, s.date)]) readPage(s.cell, s.date);
    // read once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, saves.length]);

  const [toast, setToast] = useState<string | null>(p.arrived ?? null);

  /* ---- kept sentences ---- */
  const { lines, keep, drop } = useSavedLines();
  // per brief, the words of the sentences kept from it
  const keptOf = useMemo(() => {
    const by = new Map<string, Set<string>>();
    for (const l of lines) {
      const key = briefKey(l.cell, l.date);
      if (!by.has(key)) by.set(key, new Set());
      by.get(key)!.add(l.text);
    }
    return by;
  }, [lines]);
  /** A kept sentence the reader asked to see: its brief and its words. */
  const [focus, setFocus] = useState<{ key: string; text: string } | null>(null);
  const copyLines = useCallback((list: SavedLine[]): void => {
    const done = (ok: boolean): void =>
      setToast(ok ? '문장 ' + list.length + '개를 복사했어요' : '복사하지 못했어요');
    try {
      navigator.clipboard.writeText(linesText(list)).then(
        () => done(true),
        () => done(false)
      );
    } catch {
      done(false);
    }
  }, []);
  useEffect(() => {
    if (toast === null) return undefined;
    const id = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast]);

  const share = useCallback(async (field: EditionField): Promise<void> => {
    if (!field.date || !field.headline) return;
    const url = window.location.origin + briefPath({ cell: field.cell, date: field.date });
    const sent = await shareToKakao({
      headline: field.headline,
      domain: field.title,
      date: field.date,
      url,
    }).catch(() => false);
    if (sent) {
      recordBriefEvent('share', { cell: field.cell, seenDate: field.date, value: 'kakao' });
      return;
    }
    const r = await shareBrief(field.headline, url);
    recordBriefEvent('share', { cell: field.cell, seenDate: field.date, value: r });
    if (r === 'copied') setToast(SHARE_COPIED);
    if (r === 'failed') setToast(SHARE_FAILED);
  }, []);

  /* ---- what the screens draw ---- */
  const readNow = (f: EditionField): boolean =>
    f.date !== null && isRead(record, f.cell, f.date, f.headline);
  const states: FieldState[] = fields.map((f) =>
    f.date === null ? 'none' : readNow(f) ? 'read' : f.cell === now?.cell ? 'now' : 'new'
  );
  const readCount = open.filter(readNow).length;
  const totals = useMemo(() => {
    let videos = 0;
    let seconds: number | null = 0;
    let readMin = 0;
    for (const f of open) {
      const page = pages[briefKey(f.cell, f.date!)];
      if (!page) return null;
      videos += page.videos.length;
      const s = videoSeconds(page);
      seconds = seconds === null || s === null ? null : seconds + s;
      readMin += readMinutes(page);
    }
    return open.length > 0 ? { videos, seconds, readMin } : null;
  }, [open, pages]);

  // the persona whose edition follows this one: a day's briefs are read on, one persona after another
  const views = p.persona?.options ?? [];
  const nextView = views[views.findIndex((o) => o.value === p.persona?.value) + 1] ?? null;
  const personaRef = useRef(p.persona);
  personaRef.current = p.persona;
  /** The person being changed to: drawn over the pages while their briefs are read. */
  const [toView, setToView] = useState<string | null>(null);
  const persona: BriefPersonaView | undefined = p.persona
    ? {
        ...p.persona,
        onPick: (value) => {
          if (value === p.persona!.value || p.persona!.busy) return;
          setToView(value);
          p.persona!.onPick(value);
        },
      }
    : undefined;
  const arriving = persona?.busy ? (views.find((o) => o.value === toView) ?? null) : null;
  /** The field after the one on screen; after the last, the next persona's first field, or the end. */
  const onward = (from: number = atRef.current): void => {
    const i = from + 1;
    if (open[i]) return go(i, 'turn', true);
    const view = personaRef.current;
    if (nextView && view && !view.busy) {
      // the change comes back to the first field of today
      onWhere.current?.({ cell: open[0]?.cell ?? null, tab: 'cover' });
      setToView(nextView.value);
      view.onPick(nextView.value);
    } else if (!nextView) push({ kind: 'end' });
  };

  // one set of handlers per brief, made when its page is first drawn
  const handlers = useRef(new Map<string, ArticleEvents>());
  const eventsOf = (cell: string, date: string): ArticleEvents => {
    const key = briefKey(cell, date);
    const had = handlers.current.get(key);
    if (had) return had;
    const where = { cell, seenDate: date };
    const usage = { cell, date };
    const made: ArticleEvents = {
      onSentenceTap: (sentenceId, videoId, from) => {
        recordBriefEvent('sentence_tap', { ...where, sentenceId, videoId, value: from });
        void postUsageEvent({
          kind: 'source_sheet_open',
          ...usage,
          video_id: videoId,
          value: from,
        });
      },
      onEvidence: (videoId, from) =>
        void postUsageEvent({ kind: 'evidence_open', ...usage, video_id: videoId, value: from }),
      onVideoFull: (videoId, from) => {
        recordBriefEvent('video_full', { ...where, videoId, value: from });
        void postUsageEvent({ kind: 'source_sheet_full', ...usage, video_id: videoId });
      },
      onReadDepth: (paragraph) => recordBriefEvent('read_depth', { ...where, paragraph }),
      onWatched: (videoId, seconds) =>
        void postUsageEvent({
          kind: 'source_sheet_watch',
          ...usage,
          video_id: videoId,
          value: String(seconds),
        }),
      onRange: (r, sentenceId, sheet) =>
        recordBriefEvent('play_range', { ...r, ...where, sentenceId, value: sheet }),
      onReaction: (value) => {
        cache.current!.setFeedback(cell, date, value);
        recordBriefEvent('reaction', { ...where, value });
        void postBriefFeedback({ cell, date, value }).catch(() => undefined);
      },
    };
    handlers.current.set(key, made);
    return made;
  };
  /** The reader went on from a field's first screen: its brief is open (once per field). */
  const begun = useRef(new Set<string>());
  const begin = (f: EditionField): void => {
    const key = briefKey(f.cell, f.date!);
    if (begun.current.has(key)) return;
    begun.current.add(key);
    recordBriefEvent('headline_select', { cell: f.cell, seenDate: f.date!, value: 'scroll' });
    void postUsageEvent({ kind: 'brief_open', cell: f.cell, date: f.date! });
  };

  const article = pushed?.kind === 'article' ? pushed : null;
  const artField = article?.field;
  const artKey = artField ? briefKey(artField.cell, artField.date!) : '';

  const savedRows: SavedRow[] = saves.map((s) => ({
    cell: s.cell,
    date: s.date,
    title: fields.find((f) => f.cell === s.cell)?.title ?? s.cell,
    headline:
      pages[briefKey(s.cell, s.date)]?.headline ??
      fields.find((f) => f.cell === s.cell && f.date === s.date)?.headline ??
      null,
    saved: s.saved,
  }));

  if (!ready)
    return (
      <div className="ed" lang="ko" data-testid="ed-boot">
        <main id="main-content" className="ed-frame" aria-busy="true" />
      </div>
    );

  const stills: Record<string, string> = {};
  for (const f of open) {
    const first = pages[briefKey(f.cell, f.date!)]?.videos[0];
    if (first) stills[f.cell] = first.video_id;
  }
  /** What keeps a sentence of a brief, or lets it go. */
  const keepIn =
    (f: EditionField, page: MorningPage | undefined) =>
    (sn: { text: string; sources: Array<{ video_id: string; t: number }> }, to: boolean): void => {
      const id = lineId(f.cell, f.date!, sn.text);
      if (!to) return drop(id);
      keep({
        id,
        cell: f.cell,
        title: f.title,
        date: f.date!,
        headline: page?.headline ?? f.headline ?? '',
        text: sn.text,
        videoId: sn.sources[0]?.video_id ?? null,
        t: sn.sources[0]?.t ?? 0,
        day: p.today,
      });
    };
  const onKey = open[at] ? briefKey(open[at]!.cell, open[at]!.date!) : null;
  const topSlim = tab === 'cover' && (slim || (docked !== null && docked === onKey));
  return (
    <div className="ed" lang="ko" data-testid="ed-root">
      <main id="main-content" className="ed-frame" ref={setFrame}>
        <div className="ed-tab" data-today="" hidden={tab !== 'cover'} data-testid="ed-tab-cover">
          {/* the top lies over the pages: it gives its room to the text as the menu does, and no
              page changes its size when it goes or comes back */}
          <div className="ed-top" data-slim={topSlim ? '' : undefined} data-testid="ed-top">
            <TopBar
              today={p.today}
              persona={persona}
              wait={!!p.personaWait}
              dark={dark}
              onViews={openPeople}
            />
            {open.length > 0 ? (
              <FieldTabs
                fields={open}
                at={at}
                read={open.map(readNow)}
                onGo={(i) => go(i, 'turn', true)}
              />
            ) : null}
          </div>
          {open.length === 0 ? (
            <div className="ed-wait">아직 준비된 브리프가 없습니다</div>
          ) : (
            <div
              ref={pager}
              className="ed-pager"
              data-busy={p.persona?.busy ? '' : undefined}
              data-fresh={p.arrived ? '' : undefined}
              data-testid="ed-pager"
            >
              {open.map((f, i) => {
                const key = briefKey(f.cell, f.date!);
                return (
                  <section
                    key={f.cell}
                    className="ed-page"
                    data-testid="ed-cover"
                    data-cell={f.cell}
                    aria-label={f.title}
                    style={tintOf(f.no)}
                  >
                    <EditionArticle
                      mode="page"
                      today={p.today}
                      active={i === at && tab === 'cover' && pushed === null}
                      views={<OtherViews persona={persona} />}
                      field={f}
                      page={pages[key] ?? null}
                      failed={failed.has(key)}
                      startVideo={null}
                      next={open[i + 1] ?? null}
                      nextView={nextView}
                      saved={isSaved(f)}
                      onSave={(to) => save(f.cell, f.date!, to)}
                      onShare={() => void share(f)}
                      onBack={back}
                      onRead={() => markRead(p.today, f.cell, f.date!, open.length, f.headline)}
                      onNext={() => {
                        markRead(p.today, f.cell, f.date!, open.length, f.headline);
                        onward(i);
                      }}
                      onBegin={() => begin(f)}
                      onMove={(to) => {
                        if (i === atRef.current) setSlim(to === 'down');
                      }}
                      onDock={(on) => setDocked((was) => (on ? key : was === key ? null : was))}
                      kept={keptOf.get(key)}
                      onKeep={keepIn(f, pages[key])}
                      onSay={setToast}
                      focus={focus?.key === key ? focus.text : null}
                      events={eventsOf(f.cell, f.date!)}
                    />
                  </section>
                );
              })}
            </div>
          )}
        </div>
        <div className="ed-tab" hidden={tab !== 'index'}>
          <IndexScreen
            fields={fields}
            states={states}
            today={p.today}
            readCount={readCount}
            openCount={open.length}
            persona={persona}
            stills={stills}
            onViews={openPeople}
            onOpen={(f) =>
              go(
                open.findIndex((x) => x.cell === f.cell),
                'index',
                false
              )
            }
            onEnd={() => push({ kind: 'end' })}
          />
        </div>
        <div className="ed-tab" hidden={tab !== 'saved'}>
          <SavedScreen
            rows={savedRows}
            loading={!savesRead}
            lines={lines}
            today={p.today}
            onOpen={(r) => openBrief(r.cell, r.date, r.headline, 'saved')}
            onSave={(r, to) => save(r.cell, r.date, to)}
            onOpenLine={(l) => {
              setFocus({ key: briefKey(l.cell, l.date), text: l.text });
              openBrief(l.cell, l.date, l.headline, 'saved');
            }}
            onDropLine={(l) => drop(l.id)}
            onCopyLines={copyLines}
          />
        </div>
        <div
          className="ed-chrome"
          data-slim={slim && tab === 'cover' ? '' : undefined}
          data-today={tab === 'cover' ? '' : undefined}
          data-testid="ed-chrome"
        >
          <nav className="ed-nav" aria-label="메뉴">
            {TABS.map((t) => (
              <button
                key={t.tab}
                type="button"
                aria-current={tab === t.tab ? 'page' : undefined}
                data-testid={'ed-nav-' + t.tab}
                onClick={() => {
                  setSlim(false);
                  setTab(t.tab);
                }}
              >
                <NavIcon tab={t.tab} />
                <span className="ed-sr">{t.label}</span>
              </button>
            ))}
            {/* the reader's own things open as a sheet, from the same place */}
            <button
              type="button"
              aria-haspopup="dialog"
              data-testid="ed-nav-me"
              onClick={() => openSheet('me')}
            >
              <NavIcon tab="me" />
              <span className="ed-sr">나</span>
            </button>
          </nav>
        </div>
        {pushed ? (
          <div
            className="ed-push"
            data-on={on ? '' : undefined}
            data-testid="ed-push"
            style={artField ? tintOf(artField.no) : undefined}
          >
            {article && artField ? (
              <EditionArticle
                key={artKey}
                mode="push"
                active
                field={artField}
                page={pages[artKey] ?? null}
                failed={failed.has(artKey)}
                startVideo={article.startVideo}
                next={undefined}
                saved={isSaved(artField)}
                onSave={(to) => save(artField.cell, artField.date!, to)}
                onShare={() => void share(artField)}
                onBack={back}
                onRead={() => undefined}
                onNext={() => undefined}
                kept={keptOf.get(artKey)}
                onKeep={keepIn(artField, pages[artKey])}
                onSay={setToast}
                focus={focus?.key === artKey ? focus.text : null}
                events={eventsOf(artField.cell, artField.date!)}
              />
            ) : pushed.kind === 'persona' && p.persona?.custom ? (
              <PersonaForm
                custom={p.persona.custom}
                fields={fields}
                busy={p.persona.busy}
                onBack={back}
              />
            ) : (
              <EndScreen
                today={p.today}
                record={record}
                readCount={readCount}
                openCount={open.length}
                totals={totals}
                onBack={back}
                onContinue={() => {
                  const i = open.findIndex((x) => !readNow(x));
                  back();
                  if (i >= 0) go(i, 'next', false);
                }}
                onIndex={() => {
                  setTab('index');
                  back();
                }}
              />
            )}
          </div>
        ) : null}
        {persona ? (
          <PeopleSheet
            persona={persona}
            open={sheet === 'people'}
            container={frame}
            onClose={back}
            onPick={(value) => {
              back();
              persona.onPick(value);
            }}
            onAdd={() => {
              // the sheet's place in the history becomes the form's
              setSheet(null);
              setPushed({ kind: 'persona' });
              window.requestAnimationFrame(() => window.requestAnimationFrame(() => setOn(true)));
            }}
          />
        ) : null}
        <Sheet
          open={sheet === 'me'}
          onClose={back}
          container={frame}
          title={p.account.name || '내 계정'}
          note={p.account.email}
          testid="ed-me-sheet"
        >
          <MeBody
            record={record}
            today={p.today}
            lines={lines.length}
            extra={p.account.extra}
            onLogout={p.account.onLogout}
          />
        </Sheet>
        {arriving ? (
          <div className="ed-arrive" role="status" data-testid="ed-arrive">
            <PersonaFace id={arriving.value} label={arriving.label} size={ARRIVE_FACE_PX} />
            <strong>{arriving.label}</strong>
            <span>{PEOPLE_COPY.arriving}</span>
          </div>
        ) : null}
        {toast ? (
          <div className="ed-toast" role="status" data-testid="ed-toast">
            {toast}
          </div>
        ) : null}
      </main>
    </div>
  );
}
