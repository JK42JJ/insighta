import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  fetchMorningPageList,
  postBriefFeedback,
  postUsageEvent,
  fetchWatchInsight,
  type FeedHistoryItem,
  type InsightData,
  type MorningHomePages,
  type MorningPage,
  fetchHeadlineSaves,
  postHeadlineSave,
} from '@/features/morning-cards/api';
import { useAuth } from '@/features/auth/model/useAuth';
import type { FeedCell } from '@/features/morning-feed/MorningFeed';
import { useViewportFitCover, useWatchFrame } from '@/features/morning-feed/use-watch-frame';
import {
  historyMetaText,
  insightViewFromData,
  kstDateLabel,
  kstDay,
  readOnboardingSeen,
  writeOnboardingSeen,
  type InsightView,
} from '@/features/morning-feed/watch-design';
import {
  goalCells,
  goalChipState,
  unansweredInBatch,
  withBatch,
  withOneJudged,
  type GoalChipState,
  type WatchTodayMap,
  type WatchVerdict,
  type WatchVideo,
} from '@/features/morning-feed/watch-list';
import { WatchFeed, type R3Verdict } from '@/features/morning-feed/watch-r3-feed';
import { r3VideoOf } from '@/features/morning-feed/watch-r3-video';
import {
  AccountSheet,
  Avatar,
  WatchDoneR3,
  WatchInputR3,
  type R3AccountView,
  type R3ChipView,
  type R3InputState,
} from '@/features/morning-feed/watch-r3-screens';
import { ONB_LAST_STEP, WatchOnboarding } from '@/features/morning-feed/watch-screens';
import { WatchPlayer, type PlayerController } from '@/features/morning-feed/WatchPlayer';
import { WatchHome, type HomeHeadline } from '@/features/morning-feed/WatchHome';
import { evidenceOf, type HomeEvidence } from '@/features/morning-feed/home-source-model';
import {
  parseBriefAddress,
  briefPath,
  type BriefAddress,
} from '@/features/morning-feed/brief-address';
import { recordBriefEvent } from '@/features/morning-feed/brief-events';
import { toast } from '@/shared/ui/sonner';
import { shareToKakao } from '@/features/morning-feed/kakao-share';
import { SHARE_COPIED, SHARE_FAILED, shareBrief } from '@/features/morning-feed/share-brief';
import { createBriefCache, type BriefCache } from '@/features/morning-feed/brief-cache';
import { useBriefPersona } from '@/features/morning-feed/brief-persona';
import { loadBriefFonts } from '@/features/morning-feed/watch-home-fonts';
import { appBack, appBackBy, useScreenHistory } from '@/features/morning-feed/use-screen-history';
import { motionStyleVars } from '@/features/morning-feed/motion-tokens';
import { ScreenStack } from '@/features/morning-feed/ScreenStack';
import { usePressFeedback } from '@/features/morning-feed/use-press';
import { useAppShell } from '@/features/morning-feed/use-app-shell';
import './motion.css';
import {
  type BriefFeedbackProps,
  type OpenFrom,
  type OtherField,
} from '@/features/morning-feed/WatchPage';
import {
  PageWithWatch,
  type PageWithWatchProps,
  type SheetUsage,
} from '@/features/morning-feed/PageWithWatch';
import { TestClockControls } from '@/features/morning-feed/TestClockControls';
import { useTestClock } from '@/features/morning-feed/use-test-clock';
import { PageWatch, type PageWatchCards } from '@/features/morning-feed/PageWatch';
import { WatchPast } from '@/features/morning-feed/WatchPast';
import { WATCH_RETURN_PATH } from '@/shared/lib/watch-path';
import { AppNav, type AppTab } from '@/features/morning-feed/AppNav';
import { SavedScreen, type SavedItem } from '@/features/morning-feed/SavedScreen';
import { PersonaFigure } from '@/features/morning-feed/PersonaFigure';
import { homeV12Dims } from '@/features/morning-feed/home-layout-model';
import { usedParts } from '@/features/morning-feed/brief-sentences';
import './watch.css';
import './watch-r3.css';

/*
 * 시청 flow (/morning-cards?view=watch), design handoff "design_handoff_insighta_watch_v2" (수정 3):
 * 온보딩 (unchanged, first visit on this device) -> 입력 -> 카드 피드 / 몰입 재생 -> 다 본 뒤.
 * Live data: the 8 feed cells are the "요즘 많이 고르는 것" chips; pressing one opens today's
 * batch of that cell (POST /watch/batch) straight away. Chips follow GET /watch/today: no batch
 * and no candidates -> disabled, a batch answered in full -> done (opens its summary). Verdicts:
 * 좋아 = useful, 별로 = skip, swiping up without a verdict = pass (surface 'watch'); a liked card
 * that is swiped up stays 좋아.
 */

export interface WatchJudgeEvent {
  video: WatchVideo;
  verdict: WatchVerdict;
  /** Index within today's batch of the goal. */
  shownPosition: number;
}

/** Today's batch of one goal: the videos in batch order and the ones already answered here. */
export interface WatchBatchView {
  items: WatchVideo[];
  judged: Readonly<Record<string, WatchVerdict>>;
}

export interface MorningWatchProps {
  cells: FeedCell[];
  /** Per goal: today's batch size and answers, or what a new batch would get (server). */
  today: WatchTodayMap;
  /** Creates (first call of the day) or reads today's batch of the goal. */
  loadBatch: (cellLabel: string) => Promise<WatchBatchView>;
  /** "Today" as /watch/today decided it (KST, or the virtual day on stg). */
  serverDay?: string;
  /** A page's videos as watch cards with the existing verdicts (page -> watch screen). */
  loadPageCards?: (cellLabel: string, date: string) => Promise<PageWatchCards | null>;
  /** 이전 주제, newest first (server). Empty = the section is not drawn. */
  history: FeedHistoryItem[];
  /** Daily home pages; with a page for the last watched domain the new home is shown. */
  pages?: MorningHomePages | null;
  onJudge: (e: WatchJudgeEvent) => void;
  /** Resolves once the queued judgments are written (or the wait gave up), so the insight counts them. */
  whenSaved: () => Promise<void>;
  /** 온보딩 step 3. Resolves when done, whatever the outcome; the onboarding then ends. */
  connectYouTube: () => Promise<void>;
  /**
   * The main account's experiment UI (decision 2026-11-14 user test): today's videos and the
   * viewing order. Everyone else reads briefs and opens videos only from their evidence.
   */
  experiment?: boolean;
}

type Screen =
  | { kind: 'onb'; step: number }
  /** The home; `focus` = the domain whose headline to show (from a chip elsewhere or 다 본 뒤). */
  | { kind: 'input'; focus?: string }
  | {
      kind: 'watch';
      goal: FeedCell;
      /** null = the batch is on its way (skeleton). */
      list: WatchVideo[] | null;
      /** Index of each list entry in the batch (shown_position). */
      positions: number[];
    }
  | { kind: 'insight'; goal: FeedCell }
  /**
   * 한 장 of a domain and seen date (from the home or the past list, with its headline); `video` =
   * opened from a home thumbnail: the first line citing it, with the player (James 2026-12-03).
   */
  | { kind: 'page'; cell: string; date: string; headline: string; video?: string }
  /** 지난 장 목록, starting at a domain; `from` = the date being looked at when it was opened. */
  | { kind: 'past'; cell: string; from: string }
  /** Design v12 (2026-12-05) 영상: one video of a brief, from a second. */
  | { kind: 'video'; cell: string; date: string; videoId: string; t: number }
  /** Design v12 12d: the saved headlines (from the profile). */
  | { kind: 'saved' };

const R3_TO_VERDICT: Record<R3Verdict, WatchVerdict> = {
  useful: 'useful',
  skip: 'skip',
  pass: 'pass',
};

export function MorningWatch({
  cells,
  today: todayFromServer,
  loadBatch,
  history,
  pages = null,
  serverDay,
  loadPageCards,
  onJudge,
  whenSaved,
  connectYouTube,
  experiment = true,
}: MorningWatchProps): JSX.Element {
  useViewportFitCover();
  useAppShell();
  const { userName, userEmail, userAvatar, signOut } = useAuth();
  const app = useRef<HTMLDivElement>(null);
  const frame = useWatchFrame(app);
  // every screen change is a browser history entry (back returns to the previous screen)
  // an address that names a brief opens it over the home (order 2026-11-25 B8)
  const [linked] = useState<Extract<Screen, { kind: 'page' }> | null>(() =>
    linkedBrief(parseBriefAddress(window.location.search), pages, goalCells(cells))
  );
  const [screen, setScreen, stack] = useScreenHistory<Screen>(
    () =>
      readOnboardingSeen() ? { kind: 'input', focus: linked?.cell } : { kind: 'onb', step: 0 },
    sameScreen,
    () => (linked && readOnboardingSeen() ? linked : null)
  );
  useEffect(() => {
    // the address has done its work: a reload later opens what is on screen's own start, the home
    if (parseBriefAddress(window.location.search)) {
      window.history.replaceState(window.history.state, '', WATCH_RETURN_PATH);
    }
  }, []);
  /** The domain of the brief opened last: what the home shows when it is back. */
  const [lastRead, setLastRead] = useState<string | undefined>(linked?.cell);
  const openPage = (cell: string, date: string, headline: string, video?: string): void => {
    setLastRead(cell);
    setScreen({ kind: 'page', cell, date, headline, ...(video ? { video } : {}) });
  };
  // ---- design v12 (2026-12-05): the app menu, the video screen, the saved headlines ----
  /** What the home shows (domain, thumbnail): where the menu's article and video go from it. */
  const homeAt = useRef<{ cell?: string; video?: HomeEvidence }>({});
  /** The article's docked player: where the menu's video goes from the article. */
  const docked = useRef<{ videoId: string; position: () => number } | null>(null);
  /** Where the video screen's player is (the menu's 기사 opens the brief at that line). */
  const videoAt = useRef<{ videoId: string; t: number } | null>(null);
  /** The top brief's way out (its docked player's history entry goes first). */
  const pageLeave = useRef<((go: () => void) => void) | null>(null);
  /** The menu is down while an article is read downwards. */
  const [navDown, setNavDown] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  /** Back from the video screen to its brief: the line citing the video, docked at the second. */
  const [cue, setCue] = useState<{
    key: number;
    cell: string;
    date: string;
    videoId: string;
    t: number;
  } | null>(null);
  const cueSeq = useRef(0);
  const openVideo = (
    cell: string,
    date: string,
    videoId: string,
    t: number,
    from: 'home' | 'article' | 'menu'
  ): void => {
    recordBriefEvent('video_full', { cell, seenDate: date, videoId, value: from });
    void postUsageEvent({ kind: 'evidence_open', cell, date, video_id: videoId, value: from });
    setLastRead(cell);
    videoAt.current = null;
    setScreen({ kind: 'video', cell, date, videoId, t: Math.max(0, Math.floor(t)) });
  };
  const [connecting, setConnecting] = useState(false);
  // today's state per goal, moved on locally with each batch and answer so no reload is needed
  const [today, setToday] = useState<WatchTodayMap>(todayFromServer);
  // batch videos answered in this visit (the batch itself tells the earlier ones)
  const [judged, setJudged] = useState<ReadonlySet<string>>(() => new Set());
  const starting = useRef(false);
  const alive = useRef(true);
  const player = useRef<PlayerController | null>(null);
  /** README 수정 4: the sound setting is kept for the session (this visit), across cards and goals. */
  const [sound, setSound] = useState(false);
  /** Videos answered in this visit, read synchronously so a changed verdict is not counted twice. */
  const answered = useRef(new Set<string>());
  const [now] = useState(() => new Date());
  /** stg virtual today, only for an allowed account; everyone else has 제안하기 in its place. */
  const clock = useTestClock();
  /** 일에 관한 글 맞춤 in the account sheet, only when the server offers it. */
  const persona = useBriefPersona();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const goals = useMemo(() => goalCells(cells), [cells]);
  const cellOf = (label: string): FeedCell | undefined => goals.find((g) => g.label === label);
  const shortOf = (label: string): string => cellOf(label)?.short ?? label;
  const chipOf = (cell: FeedCell): GoalChipState => goalChipState(today[cell.label]);

  // 어제에 이어서 is not shown (2026-11-14): picking one of yesterday's goals had no basis
  // (newest day, then label order), so the first screen keeps the hero until it is redesigned.

  usePressFeedback(app);

  // usage counts (decision 2026-11-14 user test): the home once per visit
  const homeLogged = useRef(false);
  useEffect(() => {
    if (screen.kind !== 'input' || homeLogged.current) return;
    homeLogged.current = true;
    void postUsageEvent({ kind: 'home_open' });
  }, [screen.kind]);

  const onboardingDone = useRef(false);
  const finishOnboarding = (): void => {
    // skipped while the YouTube window was open: its end must not move the screen a second time
    if (onboardingDone.current) return;
    onboardingDone.current = true;
    writeOnboardingSeen();
    // the onboarding is not a place to go back to
    setScreen({ kind: 'input', focus: linked?.cell }, { replace: true });
    if (linked) setScreen(linked);
  };

  const onbNext = (): void => {
    if (screen.kind !== 'onb' || connecting) return;
    if (screen.step < ONB_LAST_STEP) {
      setScreen({ kind: 'onb', step: screen.step + 1 });
      return;
    }
    setConnecting(true);
    void connectYouTube().finally(() => {
      if (!alive.current) return;
      setConnecting(false);
      finishOnboarding();
    });
  };

  /** Chip / 이어서 보기: today's batch of the goal, straight to its unanswered videos. */
  const openGoal = (cell: FeedCell): void => {
    const state = chipOf(cell);
    if (state.kind === 'done') {
      setScreen({ kind: 'insight', goal: cell });
      return;
    }
    if (state.kind === 'none' || starting.current) return;
    starting.current = true;
    setScreen({ kind: 'watch', goal: cell, list: null, positions: [] });
    loadBatch(cell.label)
      .then((batch) => {
        if (!alive.current) return;
        const answered = new Set([...Object.keys(batch.judged), ...judged]);
        const rest = unansweredInBatch(batch.items, answered);
        if (batch.items.length === 0) {
          // no candidates left (nothing was stored): the chip turns disabled
          setToday((t) => ({ ...t, [cell.label]: { issued: null, judged: 0, available: 0 } }));
          setScreen({ kind: 'input' });
          return;
        }
        setToday((t) =>
          withBatch(t, cell.label, batch.items.length, batch.items.length - rest.length)
        );
        if (rest.length === 0) {
          setScreen({ kind: 'insight', goal: cell });
          return;
        }
        setScreen({
          kind: 'watch',
          goal: cell,
          list: rest.map((r) => r.video),
          positions: rest.map((r) => r.position),
        });
      })
      .catch(() => {
        /* not loaded: back to 입력, the chip can be pressed again */
        if (alive.current) setScreen({ kind: 'input' });
      })
      .finally(() => {
        starting.current = false;
      });
  };

  const verdict = (index: number, v: R3Verdict): void => {
    if (screen.kind !== 'watch' || !screen.list) return;
    const video = screen.list[index];
    if (!video?.videoId) return;
    onJudge({
      video,
      verdict: R3_TO_VERDICT[v],
      shownPosition: screen.positions[index] ?? index,
    });
    const id = video.videoId;
    const goalLabel = screen.goal.label;
    setJudged((prev) => new Set(prev).add(id));
    // a passed card changed to 좋아/별로 later is still one answered video
    if (answered.current.has(id)) return;
    answered.current.add(id);
    setToday((prev) => withOneJudged(prev, goalLabel));
  };

  // 오늘 다 봄 card on 입력: the first goal answered in full today, with its summary
  const doneCell = goals.find((g) => chipOf(g).kind === 'done') ?? null;
  const doneLabel = doneCell?.label ?? null;
  const [doneView, setDoneView] = useState<{ label: string; view: InsightView | null } | null>(
    null
  );
  useEffect(() => {
    if (screen.kind !== 'input' || !doneLabel) return undefined;
    let on = true;
    void whenSaved()
      .then(() => fetchWatchInsight(doneLabel))
      .then(
        (d) =>
          on &&
          setDoneView({
            label: doneLabel,
            view: d.reacted + d.passed > 0 ? insightViewFromData(d, shortOf) : null,
          })
      )
      .catch(() => on && setDoneView({ label: doneLabel, view: null }));
    return () => {
      on = false;
    };
    // shortOf reads `goals`, which is stable for the visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen.kind, doneLabel, whenSaved]);

  const watchList = screen.kind === 'watch' ? screen.list : null;
  const watchVideos = useMemo(() => (watchList ?? []).map(r3VideoOf), [watchList]);

  // "today" as the server decided it (virtual day on stg), else the device's KST day
  const dayToday = pages?.today ?? serverDay ?? kstDay(now);
  const testControls = clock ? <TestClockControls clock={clock} /> : undefined;
  const suggest = clock === null;
  const pageAccount = {
    name: userName ?? '',
    email: userEmail ?? '',
    avatarUrl: userAvatar,
    onLogout: () => void signOut(),
    extra: testControls,
    suggest,
    persona,
  };
  const home = useMemo(() => homeHeadlines(pages, goals), [pages, goals]);
  // the home's briefs (one per domain) are read when the home is entered and kept for the visit,
  // so opening one shows it at once; reading records nothing (brief_open is sent on opening)
  const [briefs] = useState<BriefCache>(() => createBriefCache());
  /** The evidence videos of the home's briefs, as they are read (the home's source picture). */
  const [evidence, setEvidence] = useState<Record<string, HomeEvidence[]>>({});
  /** Videos each of those briefs was made from, where the server has the count. */
  const [seen, setSeen] = useState<Record<string, number>>({});
  /** Headlines the reader saved ('cell|date'), read once for the visit (home bookmark, 2026-12-04). */
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  /** The saved headlines were read (or could not be): the saved list stops waiting. */
  const [savesRead, setSavesRead] = useState(false);
  useEffect(() => {
    let on = true;
    fetchHeadlineSaves()
      .then((rows) => on && setSaved(new Set(rows.map((r) => r.cell + '|' + r.seen_date))))
      .catch(() => undefined)
      .finally(() => on && setSavesRead(true));
    return () => {
      on = false;
    };
  }, []);
  const saveHeadline = (cell: string, date: string, to: boolean): void => {
    const key = cell + '|' + date;
    const put = (yes: boolean): void =>
      setSaved((was) => {
        const next = new Set(was);
        if (yes) next.add(key);
        else next.delete(key);
        return next;
      });
    put(to);
    recordBriefEvent('headline_save', { cell, seenDate: date, value: to ? 'on' : 'off' });
    // not stored: the mark goes back to what it was
    postHeadlineSave({ cell, date, on: to }).catch(() => put(!to));
  };
  const keepEvidence = (cell: string, pg: MorningPage | null): void => {
    if (!pg || !alive.current) return;
    setEvidence((was) => ({ ...was, [cell]: evidenceOf(pg) }));
    const n = pg.funnel?.seen;
    if (n != null && n > 0) setSeen((was) => ({ ...was, [cell]: n }));
  };
  /** Read ahead; the shown domain's text pieces of the body font too (a swap would move the text). */
  const readAhead = (cell: string): void => {
    const h = home?.pages[cell];
    if (!h) return;
    briefs
      .load(cell, h.seenDate)
      .then((pg) => keepEvidence(cell, pg))
      .catch(() => undefined);
  };
  const readAheadFonts = (cell: string): void => {
    const h = home?.pages[cell];
    if (!h) return;
    briefs
      .load(cell, h.seenDate)
      .then((pg) => {
        keepEvidence(cell, pg);
        if (pg) loadBriefFonts(briefText(pg));
      })
      .catch(() => undefined);
  };
  const onHome = screen.kind === 'input';
  useEffect(() => {
    if (!onHome || !home) return;
    if (pages?.current) briefs.seed(pages.current);
    readAheadFonts(home.initial);
    Object.keys(home.pages).forEach(readAhead);
    // entering the home; a kept brief is not read again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHome, home]);
  /** Chips everywhere (decision 2026-11-14): only domains with a page. */
  const pageChips = goals.filter((g) => !!home?.pages[g.label]);
  /** Videos of a domain left today (0 = none or not a goal). */
  const todayCount = (cell: string): number => {
    if (!experiment) return 0;
    const g = cellOf(cell);
    const c = g ? chipOf(g) : null;
    return c && c.kind === 'open' ? c.count : 0;
  };
  /** 한 장's "오늘의 영상 모두 보기": the page's own domain, while videos are left today. */
  const todayVideosOf = (cell: string): { count: number; onGo: () => void } | undefined => {
    const g = cellOf(cell);
    const n = todayCount(cell);
    return g && n > 0 ? { count: n, onGo: () => openGoal(g) } : undefined;
  };
  /** The user has at least one page: the old 다 본 뒤 screen gives way to the home. */
  const hasPages = !!pages?.current;
  /** The past lists of other domains, read once per visit (for an earlier day's 다른 분야). */
  const [lists] = useState(() => new Map<string, ReturnType<typeof fetchMorningPageList>>());
  const listOf = (cell: string): ReturnType<typeof fetchMorningPageList> => {
    const kept = lists.get(cell);
    if (kept) return kept;
    const read = fetchMorningPageList(cell);
    lists.set(cell, read);
    read.catch(() => lists.delete(cell));
    return read;
  };
  /** 다른 분야 of a brief (order 2026-11-25 B12): the other domains' briefs of the same day. */
  const otherFields: OtherFieldsBridge = {
    known: (cell, date) =>
      pageChips.flatMap((g) => {
        const h = home?.pages[g.label];
        return g.label !== cell && h?.seenDate === date
          ? [{ cell: g.label, headline: h.headline }]
          : [];
      }),
    // a domain whose newest brief is of a later day may still have one of that day
    read: async (cell, date) => {
      const later = pageChips.filter(
        (g) => g.label !== cell && (home?.pages[g.label]?.seenDate ?? '') > date
      );
      const found = await Promise.all(
        later.map((g) =>
          listOf(g.label)
            .then((rows) => rows.find((r) => r.seen_date === date))
            .then((r) => (r ? { cell: g.label, headline: r.headline } : null))
            .catch(() => null)
        )
      );
      return found.flatMap((x) => (x ? [x] : []));
    },
    order: pageChips.map((g) => g.label),
    title: shortOf,
    onPick: (from, date, o) => {
      recordBriefEvent('other_field_select', {
        cell: from,
        seenDate: date,
        from,
        to: o.cell,
      });
      openPage(o.cell, date, o.headline);
    },
    // in view: read ahead with their fonts, so opening one shows it at once
    onView: (cell, date, list) => {
      recordBriefEvent('other_fields_view', { cell, seenDate: date });
      list.forEach((o) => {
        briefs
          .load(o.cell, date)
          .then((pg) => pg && loadBriefFonts(briefText(pg)))
          .catch(() => undefined);
      });
    },
  };

  /** What a page needs to open its videos in the watch screen (session sound, judgments). */
  const pageWatch: PageWatchBridge = {
    load: (cell, date) => (loadPageCards ? loadPageCards(cell, date) : Promise.resolve(null)),
    sound,
    onSound: setSound,
    // participants' 좋아/별로 are usage, never the experiment's judgments
    onJudge: (video, verdict, index) =>
      experiment
        ? onJudge({ video, verdict, shownPosition: index })
        : void postUsageEvent({
            kind: 'video_reaction',
            cell: video.cell,
            video_id: video.videoId ?? undefined,
            value: verdict,
          }),
    onReaction: (cell, date, video, verdict) =>
      recordBriefEvent('reaction', {
        cell,
        seenDate: date,
        videoId: video.videoId ?? undefined,
        value: verdict,
      }),
    onEvidence: (cell, date, videoId, from) =>
      void postUsageEvent({ kind: 'evidence_open', cell, date, video_id: videoId, value: from }),
    onSheet: (cell, date, e) =>
      void postUsageEvent({ kind: e.kind, cell, date, video_id: e.videoId, value: e.value }),
  };

  /** Where the screen under this one is, by name ("‹ 홈"); none = the home. */
  const entries = stack.entries;
  const backOf = (depth: number, fallback: Screen): { label: string; onBack: () => void } => {
    const under = depth > 0 ? entries[depth - 1]?.screen : undefined;
    const label =
      !under || under.kind === 'input'
        ? '홈'
        : under.kind === 'page'
          ? '브리프'
          : under.kind === 'past'
            ? '지난 브리프'
            : '홈';
    return {
      label,
      onBack: () => (under ? appBack() : setScreen(fallback)),
    };
  };

  /**
   * A brief's way back: over the briefs under it to what they were opened from, the past list or
   * the home ("상단 ‹ 홈은 홈으로", order 2026-11-25 B12). The browser's back is one brief back.
   */
  const pageBackOf = (depth: number, fallback: Screen): { label: string; onBack: () => void } => {
    let i = depth - 1;
    while (i >= 0 && entries[i]!.screen.kind === 'page') i -= 1;
    const from = i >= 0 ? entries[i]!.screen : undefined;
    if (from?.kind === 'past') return { label: '지난 브리프', onBack: () => appBackBy(depth - i) };
    while (i >= 0 && entries[i]!.screen.kind !== 'input') i -= 1;
    return {
      label: '홈',
      onBack: () => (i >= 0 ? appBackBy(depth - i) : setScreen(fallback)),
    };
  };

  /** 오늘로: the home at today's brief of that domain, else of the first domain that has one. */
  const todayCellFor = (cell: string): string | undefined => {
    const isToday = (c: string): boolean => home?.pages[c]?.seenDate === dayToday;
    return [cell, home?.initial ?? cell, ...pageChips.map((g) => g.label)].find(isToday);
  };

  const openPast = (cell: string, from: string): void => {
    recordBriefEvent('past_open', { cell, seenDate: from, value: 'list' });
    setScreen({ kind: 'past', cell, from });
  };

  const renderScreen = (screen: Screen, depth: number): JSX.Element => {
    let body: JSX.Element;
    if (screen.kind === 'onb') {
      body = (
        <WatchOnboarding
          step={screen.step}
          busy={connecting}
          onNext={onbNext}
          onSkip={finishOnboarding}
        />
      );
    } else if (screen.kind === 'input') {
      let state: R3InputState = { kind: 'hero' };
      if (doneCell) {
        const v = doneView && doneView.label === doneCell.label ? doneView.view : null;
        state = {
          kind: 'done',
          goal: doneCell.short,
          stats: v ? v.stats : null,
          rows: v ? v.rows : [],
          onOpen: () => setScreen({ kind: 'insight', goal: doneCell }),
        };
      }
      const account = {
        name: userName ?? '',
        email: userEmail ?? '',
        avatarUrl: userAvatar,
        // signed out: the route's sign-in check sends the person to sign in again
        onLogout: () => void signOut(),
        extra: testControls,
        suggest,
        persona,
      };
      const focus = screen.focus && home?.pages[screen.focus] ? screen.focus : home?.initial;
      body = home ? (
        <WatchHome
          key={'home-' + focus}
          frame={frame}
          account={account}
          // decision 2026-11-14: chips only change the headline; only domains with a page
          chips={pageChips.map((g) => ({ cell: g.label, title: g.short }))}
          pages={home.pages}
          today={dayToday}
          initial={focus ?? home.initial}
          // a home opened again later in the visit has its fonts already
          settled={depth > 0}
          onShow={readAheadFonts}
          onOpen={(cell) => {
            const g = cellOf(cell);
            if (g) openGoal(g);
          }}
          show={lastRead}
          onTop={depth === entries.length - 1}
          onHeadline={(cell) =>
            recordBriefEvent('headline_view', { cell, seenDate: home.pages[cell]?.seenDate })
          }
          onSwitch={(from, to, how) =>
            recordBriefEvent('field_switch', { cell: to, from, to, value: how })
          }
          evidence={evidence}
          seen={seen}
          isSaved={(cell) => {
            const h = home.pages[cell];
            return !!h && saved.has(cell + '|' + h.seenDate);
          }}
          onSave={(cell, to) => {
            const h = home.pages[cell];
            if (h) saveHeadline(cell, h.seenDate, to);
          }}
          onEvidence={(cell, v) => {
            const h = home.pages[cell];
            if (!h) return;
            recordBriefEvent('headline_select', {
              cell,
              seenDate: h.seenDate,
              value: 'evidence',
              videoId: v.videoId,
            });
            // design v12: a thumbnail opens its video's screen
            openVideo(cell, h.seenDate, v.videoId, v.t ?? 0, 'home');
          }}
          onFocus={(cell, v) => {
            homeAt.current = { cell, video: v };
          }}
          onKakao={(cell) => {
            const h = home.pages[cell];
            if (!h) return;
            const url = shareUrlOf(cell, h.seenDate);
            void shareToKakao({
              headline: h.headline,
              domain: shortOf(cell),
              date: h.seenDate,
              url,
            }).then((sent) => {
              if (sent) {
                recordBriefEvent('share', { cell, seenDate: h.seenDate, value: 'kakao' });
                return;
              }
              // the SDK could not be read (offline, blocked): the system's share sheet or a copy
              void shareBrief(h.headline, url).then((r) => {
                if (r === 'shared' || r === 'copied')
                  recordBriefEvent('share', { cell, seenDate: h.seenDate, value: r });
                if (r === 'copied') toast(SHARE_COPIED);
                else if (r === 'failed') toast(SHARE_FAILED);
              });
            });
          }}
          onOpenPage={(cell, via) => {
            const h = home.pages[cell];
            if (!h) return;
            recordBriefEvent('headline_select', { cell, seenDate: h.seenDate, value: via });
            openPage(cell, h.seenDate, h.headline);
          }}
          onPast={openPast}
        />
      ) : (
        <WatchInputR3
          frame={frame}
          dateLabel={kstDateLabel(now)}
          account={account}
          state={state}
          chips={goals.map((g) => {
            const c = chipOf(g);
            return {
              key: g.label,
              title: g.short,
              done: c.kind === 'done',
              disabled: c.kind === 'none',
              count: c.count,
              onPick: () => openGoal(g),
            };
          })}
          history={history.flatMap((h) => {
            const cell = cellOf(h.cell);
            const meta = historyMetaText(h.day, h.count);
            return cell && meta
              ? [{ key: h.cell, title: cell.short, meta, onPick: () => openGoal(cell) }]
              : [];
          })}
        />
      );
    } else if (screen.kind === 'watch') {
      body = (
        <WatchFeed
          key={screen.goal.label}
          goalTitle={screen.goal.short}
          videos={watchVideos}
          frame={frame}
          loading={screen.list === null}
          onVerdict={verdict}
          onFinish={() => setScreen({ kind: 'insight', goal: screen.goal })}
          onBack={() => setScreen({ kind: 'input' })}
          sound={sound}
          onSound={setSound}
          player={player}
          renderPlayer={(events) => (
            <WatchPlayer
              controller={player}
              onReady={events.onReady}
              onPlaying={events.onPlaying}
              onMuted={events.onMuted}
              onTick={events.onTick}
              onFailed={events.onFailed}
            />
          )}
        />
      );
    } else if (screen.kind === 'page') {
      body = (
        <LivePage
          key={screen.cell + screen.date}
          frame={frame}
          account={pageAccount}
          cell={screen.cell}
          title={shortOf(screen.cell)}
          date={screen.date}
          headline={screen.headline}
          video={screen.video}
          briefs={briefs}
          today={dayToday}
          shortOf={shortOf}
          others={otherFields}
          back={pageBackOf(depth, { kind: 'input', focus: screen.cell })}
          onPast={() => openPast(screen.cell, screen.date)}
          pageWatch={pageWatch}
          todayVideos={todayVideosOf(screen.cell)}
          experiment={experiment}
          v12={{
            onVideo: (videoId, t) => openVideo(screen.cell, screen.date, videoId, t, 'article'),
            // only on top: opening the line pushes the player's history entry
            cue:
              cue &&
              depth === entries.length - 1 &&
              cue.cell === screen.cell &&
              cue.date === screen.date
                ? { key: cue.key, videoId: cue.videoId, t: cue.t }
                : null,
            onDock: depth === entries.length - 1 ? (d) => (docked.current = d) : undefined,
            onScrollDown: depth === entries.length - 1 ? setNavDown : undefined,
            leaveRef: depth === entries.length - 1 ? pageLeave : undefined,
          }}
        />
      );
    } else if (screen.kind === 'video') {
      body = (
        <LiveVideo
          key={screen.cell + screen.date}
          frame={frame}
          cell={screen.cell}
          date={screen.date}
          videoId={screen.videoId}
          t={screen.t}
          domainTitle={shortOf(screen.cell)}
          briefs={briefs}
          pageWatch={pageWatch}
          onAt={(videoId, seconds) => {
            videoAt.current = { videoId, t: seconds };
          }}
          onGone={() => appBack()}
        />
      );
    } else if (screen.kind === 'saved') {
      body = (
        <LiveSaved
          frame={frame}
          today={dayToday}
          saved={saved}
          ready={savesRead}
          briefs={briefs}
          shortOf={shortOf}
          onOpen={(x) => {
            if (x.headline === null) return;
            recordBriefEvent('headline_select', { cell: x.cell, seenDate: x.date, value: 'saved' });
            openPage(x.cell, x.date, x.headline);
          }}
          onSave={(x, to) => saveHeadline(x.cell, x.date, to)}
        />
      );
    } else if (screen.kind === 'past') {
      body = (
        <WatchPast
          frame={frame}
          account={pageAccount}
          chips={pageChips.map((g) => ({ cell: g.label, title: g.short }))}
          initial={screen.cell}
          today={dayToday}
          load={fetchMorningPageList}
          onSwitch={(from, to) => recordBriefEvent('field_switch', { cell: to, from, to })}
          onOpen={(cell, date, headline) => {
            recordBriefEvent('past_open', { cell, seenDate: date, value: 'brief' });
            openPage(cell, date, headline);
          }}
          onToday={
            screen.from !== dayToday && todayCellFor(screen.cell)
              ? (cell) => setScreen({ kind: 'input', focus: todayCellFor(cell) })
              : undefined
          }
          back={backOf(depth, { kind: 'input' })}
        />
      );
    } else {
      // 다 본 뒤: the goals with videos left today, in the home's chip order, nothing highlighted
      const rest = goals.flatMap((g) => {
        const c = chipOf(g);
        return c.kind === 'open' && g.label !== screen.goal.label
          ? [
              {
                key: g.label,
                title: g.short,
                done: false,
                disabled: false,
                count: c.count,
                onPick: () => openGoal(g),
              },
            ]
          : [];
      });
      body = (
        <LiveDone
          frame={frame}
          goal={screen.goal}
          shortOf={shortOf}
          whenSaved={whenSaved}
          rest={rest}
          onClose={() => setScreen({ kind: 'input', focus: screen.goal.label }, { replace: true })}
          experiment={experiment}
          today={dayToday}
          account={pageAccount}
          others={otherFields}
          onPast={() => openPast(screen.goal.label, dayToday)}
          briefs={briefs}
          pageWatch={pageWatch}
          todayVideos={todayVideosOf(screen.goal.label)}
          hasPages={hasPages}
        />
      );
    }
    return body;
  };

  // ---- the app menu (design v12) ----
  const depthTop = entries.length - 1;
  const tab: AppTab | null =
    screen.kind === 'input'
      ? 'home'
      : screen.kind === 'page'
        ? 'article'
        : screen.kind === 'video'
          ? 'video'
          : null;
  const navShown =
    !!home &&
    (screen.kind === 'input' ||
      screen.kind === 'page' ||
      screen.kind === 'video' ||
      screen.kind === 'saved' ||
      screen.kind === 'past');
  const canRead = !!home && Object.keys(home.pages).length > 0;
  /** The home's shown domain and its brief. */
  const homeBrief = (): { cell: string; h: HomeHeadline } | null => {
    const cell = homeAt.current.cell ?? home?.initial;
    const h = cell ? home?.pages[cell] : undefined;
    return cell && h ? { cell, h } : null;
  };
  /** From a brief: out through it (its docked player's entry first), else at once. */
  const viaPage = (go: () => void): void => {
    const out = screen.kind === 'page' ? pageLeave.current : null;
    if (out) out(go);
    else go();
  };
  const navHome = (): void => {
    if (screen.kind === 'input') return;
    let i = depthTop - 1;
    while (i >= 0 && entries[i]!.screen.kind !== 'input') i -= 1;
    viaPage(() => {
      if (i >= 0) appBackBy(depthTop - i);
      else setScreen({ kind: 'input' });
    });
  };
  const navArticle = (): void => {
    if (screen.kind === 'page') return;
    if (screen.kind === 'video') {
      const at = videoAt.current ?? { videoId: screen.videoId, t: screen.t };
      cueSeq.current += 1;
      setCue({
        key: cueSeq.current,
        cell: screen.cell,
        date: screen.date,
        videoId: at.videoId,
        t: Math.floor(at.t),
      });
      const under = entries[depthTop - 1]?.screen;
      if (under?.kind === 'page' && under.cell === screen.cell && under.date === screen.date) {
        appBack();
        return;
      }
      const headline =
        briefs.peek(screen.cell, screen.date)?.headline ??
        (home?.pages[screen.cell]?.seenDate === screen.date
          ? home.pages[screen.cell]!.headline
          : '');
      openPage(screen.cell, screen.date, headline);
      return;
    }
    const b = homeBrief();
    if (!b) return;
    recordBriefEvent('headline_select', { cell: b.cell, seenDate: b.h.seenDate, value: 'menu' });
    openPage(b.cell, b.h.seenDate, b.h.headline);
  };
  const navVideo = (): void => {
    if (screen.kind === 'video') return;
    if (screen.kind === 'page') {
      const d = docked.current;
      if (d) {
        const at = d.position();
        const { cell, date } = screen;
        viaPage(() => openVideo(cell, date, d.videoId, at, 'menu'));
        return;
      }
      const pg = briefs.peek(screen.cell, screen.date);
      const first = pg?.videos[0];
      if (pg && first)
        openVideo(
          screen.cell,
          screen.date,
          first.video_id,
          usedParts(pg, first.video_id)[0]?.t ?? 0,
          'menu'
        );
      return;
    }
    const b = homeBrief();
    if (!b) return;
    const v = homeAt.current.cell === b.cell ? homeAt.current.video : undefined;
    const first = v ?? evidence[b.cell]?.[0];
    if (first) openVideo(b.cell, b.h.seenDate, first.videoId, first.t ?? 0, 'menu');
  };
  const navAvatar = persona?.value ? (
    <PersonaFigure persona={persona.value} />
  ) : (
    <Avatar url={userAvatar} size={30} icon={18} />
  );
  // where 제안하기 is sent from: the screen and the brief on it (the home's shown one)
  const homeNow = screen.kind === 'input' ? homeBrief() : null;
  const acctWhere =
    screen.kind === 'page' || screen.kind === 'video'
      ? { screen: screen.kind, cell: screen.cell, date: screen.date }
      : homeNow
        ? { screen: 'home', cell: homeNow.cell, date: homeNow.h.seenDate }
        : { screen: screen.kind === 'input' ? 'home' : screen.kind };

  // screens under the top stay mounted only when going back to them should not read them again
  // (home, brief, past briefs); the video and summary screens are drawn only on top
  const layers = entries.flatMap((e, d) =>
    d === entries.length - 1 || KEPT.has(e.screen.kind)
      ? [{ id: e.id, node: renderScreen(e.screen, d) }]
      : []
  );
  return (
    <div className="mf-w">
      <div
        ref={app}
        className="mf-w-app"
        lang="ko"
        data-testid="mf-watch-root"
        data-experiment={experiment ? '' : undefined}
        style={motionStyleVars()}
      >
        <ScreenStack layers={layers} move={stack.move} />
        {navShown ? (
          <AppNav
            active={tab}
            canRead={canRead}
            hidden={screen.kind === 'page' && navDown}
            safeBottom={frame.safeBottom}
            onHome={navHome}
            onArticle={navArticle}
            onVideo={navVideo}
            onProfile={() => setAcctOpen(true)}
            avatar={navAvatar}
          />
        ) : null}
        {acctOpen ? (
          <AccountSheet
            account={pageAccount}
            where={acctWhere}
            onClose={() => setAcctOpen(false)}
            saved={{
              count: saved.size,
              onOpen: () => {
                if (screen.kind !== 'saved') setScreen({ kind: 'saved' });
              },
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Screens kept mounted under the top (decision 2026-11-14 "앱처럼 반응"). */
const KEPT: ReadonlySet<Screen['kind']> = new Set(['input', 'page', 'past']);

/** The same screen updated (a batch arriving, the onboarding's next step): no new history entry. */
function sameScreen(a: Screen, b: Screen): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'watch' && b.kind === 'watch') return a.goal.label === b.goal.label;
  return a.kind === 'onb';
}

interface PageWatchBridge {
  load: (cell: string, date: string) => Promise<PageWatchCards | null>;
  sound: boolean;
  onSound: (on: boolean) => void;
  onJudge: (video: WatchVideo, verdict: WatchVerdict, index: number) => void;
  onReaction: (cell: string, date: string, video: WatchVideo, verdict: WatchVerdict) => void;
  /** A source link or an evidence row opened a video (usage count). */
  onEvidence: (cell: string, date: string, videoId: string, from: OpenFrom) => void;
  /** The source sheet was opened, played, left for the full video or closed (usage count). */
  onSheet: (cell: string, date: string, e: SheetUsage) => void;
}

interface OtherHeadline {
  cell: string;
  headline: string;
}

/** What 다른 분야 needs from the visit. */
interface OtherFieldsBridge {
  /** Headlines of that day already on the home. */
  known: (cell: string, date: string) => OtherHeadline[];
  /** The rest of that day's, for a brief of an earlier day. */
  read: (cell: string, date: string) => Promise<OtherHeadline[]>;
  /** The home's chip order. */
  order: string[];
  title: (cell: string) => string;
  onPick: (from: string, date: string, o: OtherHeadline) => void;
  onView: (cell: string, date: string, list: OtherHeadline[]) => void;
}

/** The end of a brief: the other domains' headlines of its day (order 2026-11-25 B12). */
function useOtherFields(
  bridge: OtherFieldsBridge,
  cell: string,
  date: string,
  ready: boolean
): { others: OtherField[]; onOthersView: () => void } {
  const [more, setMore] = useState<OtherHeadline[]>([]);
  const ref = useRef(bridge);
  ref.current = bridge;
  useEffect(() => {
    if (!ready) return undefined;
    let on = true;
    void ref.current.read(cell, date).then((r) => on && r.length > 0 && setMore(r));
    return () => {
      on = false;
    };
  }, [cell, date, ready]);
  const at = (c: string): number => bridge.order.indexOf(c);
  const list = [...bridge.known(cell, date), ...more].sort((a, b) => at(a.cell) - at(b.cell));
  return {
    others: list.map((o) => ({
      cell: o.cell,
      title: bridge.title(o.cell),
      headline: o.headline,
      onPick: () => bridge.onPick(cell, date, o),
    })),
    onOthersView: () => bridge.onView(cell, date, list),
  };
}

/** A brief's shared address. */
function shareUrlOf(cell: string, date: string): string {
  return window.location.origin + briefPath({ cell, date });
}

/** The brief an address names, when its domain is one of the shown ones. */
function linkedBrief(
  address: BriefAddress | null,
  pages: MorningHomePages | null,
  goals: readonly FeedCell[]
): Extract<Screen, { kind: 'page' }> | null {
  const home = homeHeadlines(pages, goals);
  const h = address ? home?.pages[address.cell] : undefined;
  if (!address || !h) return null;
  return {
    kind: 'page',
    cell: address.cell,
    date: address.date,
    headline: h.seenDate === address.date ? h.headline : '',
  };
}

/**
 * Daily home (decision 2026-11-14): shown whenever the user has a page. The server picks the
 * domain (last judged, or the newest page when that domain has none); the others give their
 * newest headline. null = no page at all: the current input screen.
 */
function homeHeadlines(
  pages: MorningHomePages | null,
  goals: readonly FeedCell[]
): { initial: string; pages: Record<string, HomeHeadline> } | null {
  const cur = pages?.current;
  const isGoal = (label: string): boolean => goals.some((g) => g.label === label);
  if (!pages || !cur || !isGoal(cur.domain)) return null;
  const out: Record<string, HomeHeadline> = {
    [cur.domain]: { headline: cur.headline, seenDate: cur.seen_date },
  };
  for (const o of pages.others) {
    if (isGoal(o.domain)) out[o.domain] = { headline: o.headline, seenDate: o.seen_date };
  }
  return { initial: cur.domain, pages: out };
}

/** 다 본 뒤 for one goal, read after today's answers are written so it counts them. */
function LiveDone({
  frame,
  goal,
  shortOf,
  whenSaved,
  rest,
  onClose,
  today,
  account,
  others,
  onPast,
  pageWatch,
  todayVideos,
  hasPages,
  experiment,
  briefs,
}: {
  frame: ReturnType<typeof useWatchFrame>;
  goal: FeedCell;
  shortOf: (label: string) => string;
  whenSaved: () => Promise<void>;
  /** Goals with videos left today, home chip order. */
  rest: R3ChipView[];
  onClose: () => void;
  /** Today in KST ('YYYY-MM-DD'): the day whose page replaces this screen when it exists. */
  today: string;
  account: R3AccountView;
  others: OtherFieldsBridge;
  onPast: () => void;
  pageWatch: PageWatchBridge;
  todayVideos?: { count: number; onGo: () => void };
  /** The user has a page: without today's page, back to the home instead of 다 본 뒤. */
  hasPages: boolean;
  experiment: boolean;
  briefs: BriefCache;
}): JSX.Element {
  const [data, setData] = useState<InsightData | null>(null);
  /** undefined = still reading; null = no page today (the done screen as it was). */
  const [page, setPage] = useState<MorningPage | null | undefined>(() =>
    briefs.peek(goal.label, today)
  );
  useEffect(() => {
    let on = true;
    void whenSaved()
      .then(() => fetchWatchInsight(goal.label))
      .then((d) => on && setData(d))
      .catch(() => on && setData(null));
    return () => {
      on = false;
    };
  }, [whenSaved, goal.label]);
  useEffect(() => {
    let on = true;
    briefs
      .load(goal.label, today)
      .then((pg) => on && setPage(pg))
      .catch(() => on && setPage(null));
    return () => {
      on = false;
    };
  }, [briefs, goal.label, today]);
  const view = data && data.reacted + data.passed > 0 ? insightViewFromData(data, shortOf) : null;
  const other = useOtherFields(others, goal.label, today, !!page);
  // decision 2026-11-14: no page today but pages elsewhere -> the home, not the old stats screen
  const toHome = page === null && hasPages;
  useEffect(() => {
    if (toHome) onClose();
  }, [toHome, onClose]);
  // a page for today replaces 다 본 뒤 (decision 2026-11-14); nothing is drawn while it is read
  if (page === undefined || toHome)
    return <div className="mf-w3-root" data-testid="mf-w-done-wait" />;
  if (page) {
    return (
      <PageWithWatch
        frame={frame}
        account={account}
        page={page}
        domainTitle={goal.short}
        order={(view?.rows ?? []).map((r) => ({ key: r.key, title: r.title }))}
        {...other}
        shareUrl={shareUrlOf(goal.label, page.seen_date)}
        today={today}
        back={{ label: '홈', onBack: onClose }}
        onPast={onPast}
        todayVideos={experiment ? todayVideos : undefined}
        feedback={briefFeedbackOf(briefs, goal.label, page)}
        loadCards={() => pageWatch.load(goal.label, page.seen_date)}
        sound={pageWatch.sound}
        onSound={pageWatch.onSound}
        onJudge={(video, verdict, index) => {
          pageWatch.onJudge(video, verdict, index);
          pageWatch.onReaction(goal.label, page.seen_date, video, verdict);
        }}
        onEvidence={(id, from) => pageWatch.onEvidence(goal.label, page.seen_date, id, from)}
        onSheet={(e) => pageWatch.onSheet(goal.label, page.seen_date, e)}
      />
    );
  }
  return (
    <WatchDoneR3 frame={frame} goalTitle={goal.short} view={view} rest={rest} onClose={onClose} />
  );
}

/** 한 장 opened from the home or the past list; 본 순서 only for a page of today. */
function LivePage({
  frame,
  account,
  cell,
  title,
  date,
  headline,
  video,
  briefs,
  today,
  shortOf,
  others,
  back,
  onPast,
  pageWatch,
  todayVideos,
  experiment,
  v12,
}: {
  frame: ReturnType<typeof useWatchFrame>;
  account: R3AccountView;
  /** Design v12 (2026-12-05): the top player, the app's video screen and menu. */
  v12?: Pick<PageWithWatchProps, 'onVideo' | 'cue' | 'onDock' | 'onScrollDown' | 'leaveRef'>;
  cell: string;
  title: string;
  date: string;
  /** The headline handed over by the home or the past list: drawn before the brief is read. */
  headline: string;
  /** Opened from a home thumbnail: the first line citing this video, with the player. */
  video?: string;
  /** Briefs kept for the visit: a kept one is shown at once and not read again. */
  briefs: BriefCache;
  today: string;
  shortOf: (label: string) => string;
  others: OtherFieldsBridge;
  back: { label: string; onBack: () => void };
  onPast: () => void;
  pageWatch: PageWatchBridge;
  todayVideos?: { count: number; onGo: () => void };
  experiment: boolean;
}): JSX.Element {
  const [page, setPage] = useState<MorningPage | null | undefined>(() => briefs.peek(cell, date));
  const [order, setOrder] = useState<Array<{ key: string; title: string }>>([]);
  useEffect(() => {
    let on = true;
    void postUsageEvent({ kind: 'brief_open', cell, date });
    // a kept brief resolves with itself; one that came with the home is read once (its reaction)
    const known = briefs.peek(cell, date);
    briefs
      .load(cell, date)
      .then((pg) => on && (pg || !known) && setPage(pg))
      .catch(() => on && !known && setPage(null));
    if (experiment && date === today) {
      fetchWatchInsight(cell)
        .then((d) => {
          if (!on || d.reacted + d.passed === 0) return;
          setOrder(
            insightViewFromData(d, shortOf).rows.map((r) => ({ key: r.key, title: r.title }))
          );
        })
        .catch(() => undefined);
    }
    return () => {
      on = false;
    };
    // one page per mount (keyed by cell and date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const other = useOtherFields(others, cell, date, !!page);
  // not found: back (the link that led here is stale)
  useEffect(() => {
    if (page === null) back.onBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  return (
    <PageWithWatch
      frame={frame}
      account={account}
      page={page ?? null}
      title={{ headline, seenDate: date }}
      domainTitle={title}
      order={order}
      {...other}
      shareUrl={shareUrlOf(cell, date)}
      openAt={video}
      today={today}
      back={back}
      onPast={onPast}
      todayVideos={experiment ? todayVideos : undefined}
      feedback={page ? briefFeedbackOf(briefs, cell, page) : undefined}
      loadCards={() => pageWatch.load(cell, date)}
      sound={pageWatch.sound}
      onSound={pageWatch.onSound}
      onJudge={(video, verdict, index) => {
        pageWatch.onJudge(video, verdict, index);
        pageWatch.onReaction(cell, date, video, verdict);
      }}
      onEvidence={(id, from) => pageWatch.onEvidence(cell, date, id, from)}
      onSheet={(e) => pageWatch.onSheet(cell, date, e)}
      {...(v12 ? { ...v12, dock: true, bare: true } : {})}
    />
  );
}

/**
 * The video screen of the app menu (design v12 영상, 2026-12-05) drawn as the earlier one (James
 * 2026-12-06 "영상재생 화면은 기존 버전으로"): the brief's videos in the watch feed, moved through
 * by swiping up and down, on the ground coloured from each video (PageWatch). The menu stays under
 * it, so the feed keeps its height free.
 */
function LiveVideo({
  frame,
  cell,
  date,
  videoId,
  t,
  domainTitle,
  briefs,
  pageWatch,
  onAt,
  onGone,
}: {
  frame: ReturnType<typeof useWatchFrame>;
  cell: string;
  date: string;
  videoId: string;
  t: number;
  domainTitle: string;
  briefs: BriefCache;
  pageWatch: PageWatchBridge;
  onAt: (videoId: string, seconds: number) => void;
  /** The brief cannot be read or has no videos: back. */
  onGone: () => void;
}): JSX.Element {
  const [page, setPage] = useState<MorningPage | null | undefined>(() => briefs.peek(cell, date));
  useEffect(() => {
    let on = true;
    briefs
      .load(cell, date)
      .then((pg) => on && setPage(pg))
      .catch(() => on && setPage((was) => was ?? null));
    return () => {
      on = false;
    };
    // one brief per mount (keyed by cell and date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (page === null) onGone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  const parts = useCallback((id: string) => (page ? usedParts(page, id) : []), [page]);
  const fit = useMemo(() => ({ ...frame, safeBottom: frame.safeBottom + NAV_ROOM_PX }), [frame]);
  if (!page) return <div className="mf-w3-root" data-testid="mf-video-wait" />;
  return (
    <div className="mf-w3-root" data-testid="mf-video">
      <PageWatch
        frame={fit}
        goalTitle={domainTitle}
        load={() => pageWatch.load(cell, date)}
        start={{ videoId, t }}
        parts={parts}
        onRange={(r) =>
          recordBriefEvent('play_range', { ...r, cell, seenDate: date, value: 'video' })
        }
        sound={pageWatch.sound}
        onSound={pageWatch.onSound}
        onJudge={(video, verdict, index) => {
          pageWatch.onJudge(video, verdict, index);
          pageWatch.onReaction(cell, date, video, verdict);
        }}
        onClose={onGone}
        onAt={onAt}
      />
    </div>
  );
}

/** The app menu's height (AppNav). */
const NAV_ROOM_PX = 52;

/** Design v12 12d: the saved headlines, newest brief first, their headlines read as needed. */
function LiveSaved({
  frame,
  today,
  saved,
  ready,
  briefs,
  shortOf,
  onOpen,
  onSave,
}: {
  frame: ReturnType<typeof useWatchFrame>;
  today: string;
  saved: ReadonlySet<string>;
  ready: boolean;
  briefs: BriefCache;
  shortOf: (label: string) => string;
  onOpen: (x: SavedItem) => void;
  onSave: (x: SavedItem, to: boolean) => void;
}): JSX.Element {
  // the rows of the list as it was opened: one taken off stays, so it can be saved again
  const [keys, setKeys] = useState<string[]>(() => [...saved]);
  useEffect(() => {
    if (ready) setKeys((was) => [...new Set([...was, ...saved])]);
    // the list as read once the saves are in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  const [heads, setHeads] = useState<Record<string, string | null>>({});
  const rows = useMemo(
    () =>
      keys
        .map((k) => {
          const [cell = '', date = ''] = k.split('|');
          return { k, cell, date };
        })
        .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)),
    [keys]
  );
  useEffect(() => {
    let on = true;
    rows.forEach((r) => {
      if (r.k in heads) return;
      const kept = briefs.peek(r.cell, r.date);
      if (kept) {
        setHeads((was) => ({ ...was, [r.k]: kept.headline }));
        return;
      }
      briefs
        .load(r.cell, r.date)
        .then((pg) => on && setHeads((was) => ({ ...was, [r.k]: pg?.headline ?? null })))
        .catch(() => undefined);
    });
    return () => {
      on = false;
    };
    // each row is read once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const items: SavedItem[] = rows.map((r) => ({
    cell: r.cell,
    date: r.date,
    domainTitle: shortOf(r.cell),
    headline: heads[r.k] ?? null,
    saved: saved.has(r.k),
  }));
  const gapTop = homeV12Dims(frame.width, frame.vh, {
    top: frame.safeTop,
    bottom: frame.safeBottom,
  }).gapT;
  return (
    <SavedScreen
      frame={frame}
      today={today}
      items={items}
      loading={!ready}
      gapTop={gapTop}
      onOpen={onOpen}
      onSave={onSave}
    />
  );
}

/** 이 브리프가 쓸모 있었나요: saved with the viewer, domain and date (decision 2026-11-14). */
function briefFeedbackOf(briefs: BriefCache, cell: string, page: MorningPage): BriefFeedbackProps {
  const date = page.seen_date;
  return {
    value: page.feedback ?? null,
    onPick: (value) => {
      // kept with the brief, so opening it again shows it without a read
      const was = briefs.peek(cell, date)?.feedback ?? null;
      briefs.setFeedback(cell, date, value);
      return postBriefFeedback({ cell, date, value }).then(
        () => recordBriefEvent('reaction', { cell, seenDate: date, value }),
        (e: unknown) => {
          briefs.setFeedback(cell, date, was);
          throw e;
        }
      );
    },
  };
}

/** Everything a brief's text draws, for its font pieces. */
function briefText(pg: MorningPage): string {
  return [
    ...pg.core.map((c) => c.text),
    ...pg.note.flatMap((n) => [n.heading, ...n.paragraphs.map((q) => q.text)]),
    ...pg.videos.flatMap((v) => [v.title, v.channel, v.useful_for]),
  ].join(' ');
}
