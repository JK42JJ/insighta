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
  readMinutes,
  videoSeconds,
  shortDate,
  type EditionField,
} from '@/features/edition/edition-model';
import { EditionArticle, type ArticleEvents } from '@/features/edition/EditionArticle';
import { PersonaForm } from '@/features/edition/EditionPersona';
import {
  Cover,
  EndScreen,
  IndexScreen,
  MeScreen,
  SavedScreen,
  Turn,
  type FieldState,
  type SavedRow,
} from '@/features/edition/EditionScreens';
import { readPlaces, useReadRecord } from '@/features/edition/use-read-record';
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
 * The edition app (WO-2026-12-18-edition-app): today's briefs as one edition. Four screens stay
 * mounted under the menu (cover, index, saved, profile) and are switched by showing one of them;
 * an article or the edition's end slides over them. The covers are one sideways scroller with
 * snap points, so going between fields is the browser's own scrolling. The cover holds no
 * picture; the small stills an article shows are read while its cover is on screen.
 */

export interface EditionAppProps {
  cells: FeedApiCell[];
  home: MorningHomePages;
  /** 'YYYY-MM-DD' as the server decided it. */
  today: string;
  account: { name: string; email: string; onLogout: () => void; extra?: ReactNode };
  persona?: BriefPersonaView;
  /** For tests: the briefs' reads. */
  cache?: BriefCache;
}

type Tab = 'cover' | 'index' | 'saved' | 'me';
type Pushed =
  | { kind: 'article'; field: EditionField; startVideo: { videoId: string; t: number } | null }
  | { kind: 'end' }
  | { kind: 'persona' };

const TABS: ReadonlyArray<{ tab: Tab; label: string }> = [
  { tab: 'cover', label: '오늘' },
  { tab: 'index', label: '목차' },
  { tab: 'saved', label: '저장' },
  { tab: 'me', label: '나' },
];
/** The pushed screen is taken away this long after it starts to leave (edition.css --ed-move). */
const MOVE_MS = 280;
const TOAST_MS = 2200;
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

  const fields = useMemo(() => editionFields(p.cells, p.home), [p.cells, p.home]);
  const open = useMemo(() => fields.filter((f) => f.date !== null), [fields]);
  const cache = useRef<BriefCache | null>(null);
  if (cache.current === null) {
    cache.current = p.cache ?? createBriefCache();
    if (p.home.current) cache.current.seed(p.home.current);
  }

  const [pages, setPages] = useState<Record<string, MorningPage>>(() =>
    p.home.current
      ? { [briefKey(p.home.current.domain, p.home.current.seen_date)]: p.home.current }
      : {}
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
  const [tab, setTab] = useState<Tab>('cover');
  // the edition opens at the first field not read yet
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      open.findIndex((f) => !record.keys.includes(briefKey(f.cell, f.date!)))
    )
  );
  // nothing is drawn before the first cover's brief is here: a cover never fills in under the eye
  const firstKey = useRef(open[at] ? briefKey(open[at]!.cell, open[at]!.date!) : null);
  const ready =
    firstKey.current === null || !!pages[firstKey.current] || failed.has(firstKey.current);
  const atRef = useRef(at);
  const pager = useRef<HTMLDivElement>(null);
  /** The cover to show when the pager is next laid out. */
  const jump = useRef<number | null>(at);
  const how = useRef<'swipe' | 'index' | 'turn' | 'next'>('swipe');
  /** The next jump is a move the reader asked for on the cover itself: it is shown as one. */
  const glide = useRef(false);

  const show = useCallback(
    (i: number): void => {
      const from = open[atRef.current];
      const to = open[i];
      if (!to || i === atRef.current) return;
      atRef.current = i;
      setAt(i);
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
        if (k === 0 && first) {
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
  const readRef = useRef<ReadonlySet<string>>(new Set());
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
    const was = pushedRef.current;
    if (was?.kind === 'article') {
      const from = Math.max(
        0,
        open.findIndex((f) => f.cell === was.field.cell)
      );
      const order = [...open.slice(from), ...open.slice(0, from)];
      const to = order.find((f) => !readRef.current.has(briefKey(f.cell, f.date!))) ?? open[from];
      const i = to ? open.indexOf(to) : -1;
      if (i >= 0 && i !== atRef.current) {
        how.current = 'next';
        jump.current = i;
        show(i);
      }
    }
    setOn(false);
    if (leave.current !== null) window.clearTimeout(leave.current);
    leave.current = window.setTimeout(() => {
      leave.current = null;
      setPushed(null);
    }, MOVE_MS);
  }, [open, show]);
  useEffect(() => {
    const onPop = (): void => {
      if (pushedRef.current) pop();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [pop]);
  const back = useCallback((): void => window.history.back(), []);

  const openArticle = useCallback(
    (
      field: EditionField,
      via: string,
      startVideo: { videoId: string; t: number } | null = null
    ): void => {
      if (!field.date) return;
      recordBriefEvent('headline_select', { cell: field.cell, seenDate: field.date, value: via });
      void postUsageEvent({ kind: 'brief_open', cell: field.cell, date: field.date });
      readPage(field.cell, field.date);
      push({ kind: 'article', field, startVideo });
    },
    [push, readPage]
  );

  // an address that names a brief opens it
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current) return;
    linked.current = true;
    const b = parseBriefAddress(window.location.search);
    if (!b) return;
    const known = fields.find((f) => f.cell === b.cell);
    if (!known) return;
    openArticle(
      known.date === b.date
        ? known
        : { ...known, date: b.date, headline: known.date === b.date ? known.headline : '' },
      'link'
    );
  }, [fields, openArticle]);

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

  const [toast, setToast] = useState<string | null>(null);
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
  // where briefs were left in this visit (read when the cover is drawn again after a brief closes)
  const places = readPlaces();
  const readKeys = useMemo(() => new Set(record.keys), [record.keys]);
  readRef.current = readKeys;
  const states: FieldState[] = fields.map((f) =>
    f.date === null
      ? 'none'
      : readKeys.has(briefKey(f.cell, f.date))
        ? 'read'
        : f.cell === now?.cell
          ? 'now'
          : 'new'
  );
  const coverStates: FieldState[] = fields.map((f, i) =>
    f.cell === now?.cell ? 'now' : states[i]!
  );
  const readCount = open.filter((f) => readKeys.has(briefKey(f.cell, f.date!))).length;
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

  const turnTo = useCallback(
    (field: EditionField): void => {
      const i = open.findIndex((f) => f.cell === field.cell);
      if (i < 0) return;
      how.current = 'turn';
      glide.current = true;
      jump.current = i;
      show(i);
    },
    [open, show]
  );

  const onRead = useCallback((f: EditionField): void => openArticle(f, 'button'), [openArticle]);
  const onShare = useCallback((f: EditionField): void => void share(f), [share]);
  const onSave = useCallback(
    (f: EditionField, to: boolean): void => {
      if (f.date) save(f.cell, f.date, to);
    },
    [save]
  );

  const article = pushed?.kind === 'article' ? pushed : null;
  const artField = article?.field;
  const artKey = artField ? briefKey(artField.cell, artField.date!) : '';
  const nextField = useMemo(() => {
    if (!artField) return null;
    const i = open.findIndex((f) => f.cell === artField.cell);
    const rest = [...open.slice(i + 1), ...open.slice(0, Math.max(0, i))];
    return (
      rest.find((f) => !readKeys.has(briefKey(f.cell, f.date!)) && f.cell !== artField.cell) ?? null
    );
  }, [artField, open, readKeys]);

  const events = useMemo<ArticleEvents | null>(() => {
    if (!artField) return null;
    const where = { cell: artField.cell, seenDate: artField.date! };
    const usage = { cell: artField.cell, date: artField.date! };
    return {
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
        cache.current!.setFeedback(artField.cell, artField.date!, value);
        recordBriefEvent('reaction', { ...where, value });
        void postBriefFeedback({ cell: artField.cell, date: artField.date!, value }).catch(
          () => undefined
        );
      },
    };
    // one set of handlers per brief
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artKey]);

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

  return (
    <div className="ed" lang="ko" data-testid="ed-root">
      <main id="main-content" className="ed-frame">
        <div className="ed-tab" hidden={tab !== 'cover'} data-testid="ed-tab-cover">
          <div className="ed-head">
            <span className="ed-brand">insighta</span>
            <span className="ed-head-meta">{shortDate(p.today)}</span>
          </div>
          {open.length === 0 ? (
            <div className="ed-wait">아직 준비된 브리프가 없습니다</div>
          ) : (
            <div ref={pager} className="ed-pager" data-testid="ed-pager">
              {open.map((f) => (
                <Cover
                  key={f.cell}
                  field={f}
                  today={p.today}
                  page={pages[briefKey(f.cell, f.date!)]}
                  read={readKeys.has(briefKey(f.cell, f.date!))}
                  partway={briefKey(f.cell, f.date!) in places}
                  saved={isSaved(f)}
                  onRead={onRead}
                  onShare={onShare}
                  onSave={onSave}
                />
              ))}
            </div>
          )}
          {open.length > 1 ? (
            <Turn
              states={coverStates}
              prev={open[at - 1] ?? null}
              next={open[at + 1] ?? null}
              onGo={turnTo}
            />
          ) : null}
        </div>
        <div className="ed-tab" hidden={tab !== 'index'}>
          <IndexScreen
            fields={fields}
            states={states}
            today={p.today}
            readCount={readCount}
            openCount={open.length}
            onOpen={(f) => openArticle(f, 'index')}
            onEnd={() => push({ kind: 'end' })}
          />
        </div>
        <div className="ed-tab" hidden={tab !== 'saved'}>
          <SavedScreen
            rows={savedRows}
            loading={!savesRead}
            onOpen={(r) => {
              const f = fields.find((x) => x.cell === r.cell);
              if (f) openArticle({ ...f, date: r.date, headline: r.headline }, 'saved');
            }}
            onSave={(r, to) => save(r.cell, r.date, to)}
          />
        </div>
        <div className="ed-tab" hidden={tab !== 'me'}>
          <MeScreen
            name={p.account.name}
            email={p.account.email}
            persona={p.persona}
            record={record}
            today={p.today}
            extra={p.account.extra}
            onAddPersona={() => push({ kind: 'persona' })}
            onLogout={p.account.onLogout}
          />
        </div>
        <nav className="ed-nav" aria-label="메뉴">
          {TABS.map((t) => (
            <button
              key={t.tab}
              type="button"
              aria-current={tab === t.tab ? 'page' : undefined}
              data-testid={'ed-nav-' + t.tab}
              onClick={() => setTab(t.tab)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        {pushed ? (
          <div className="ed-push" data-on={on ? '' : undefined} data-testid="ed-push">
            {article && artField && events ? (
              <EditionArticle
                key={artKey}
                field={artField}
                page={pages[artKey] ?? null}
                failed={failed.has(artKey)}
                startVideo={article.startVideo}
                next={nextField}
                saved={isSaved(artField)}
                onSave={(to) => save(artField.cell, artField.date!, to)}
                onShare={() => void share(artField)}
                onBack={back}
                onRead={() => markRead(p.today, artField.cell, artField.date!, open.length)}
                onNext={() => {
                  markRead(p.today, artField.cell, artField.date!, open.length);
                  if (nextField) openArticle(nextField, 'next');
                  else push({ kind: 'end' });
                }}
                events={events}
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
                  const f = open.find((x) => !readKeys.has(briefKey(x.cell, x.date!)));
                  if (f) openArticle(f, 'continue');
                }}
                onIndex={() => {
                  setTab('index');
                  back();
                }}
              />
            )}
          </div>
        ) : null}
        {toast ? (
          <div className="ed-toast" role="status">
            {toast}
          </div>
        ) : null}
      </main>
    </div>
  );
}
