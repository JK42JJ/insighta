import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { BriefFeedbackValue, MorningPage } from '@/features/morning-cards/api';
import {
  clock,
  evidenceRows,
  readMinutes,
  shortDate,
  sourcedLine,
  tickAt,
  type EditionField,
  type EvidenceRow,
} from '@/features/edition/edition-model';
import { Chevron, SaveIcon, ShareIcon } from '@/features/edition/EditionScreens';
import { keepPlace, readPlaces } from '@/features/edition/use-read-record';
import {
  briefText,
  usedParts,
  type BriefParagraph,
  type BriefSentence,
} from '@/features/morning-feed/brief-sentences';
import type { PlayRange } from '@/features/morning-feed/play-range';
import {
  SourcePlayer,
  type SourcePlayerHandle,
  type SourceTarget,
} from '@/features/morning-feed/SourcePlayer';
import { thumbUrl } from '@/features/morning-feed/thumb-load';
import { useReadDepth } from '@/features/morning-feed/use-read-depth';
import { YtThumb } from '@/features/morning-feed/YtThumb';

/*
 * One brief (WO-2026-12-18-edition-app; laid out again from the reader scenarios of
 * WO-2026-12-19-edition-usability). The text starts in the first screen. A source is the video's
 * number at note size after its sentence; touching it docks the player over the text and plays
 * that second, and the sentence is never left under the player: the text moves only as far as it
 * must and goes back when the player is closed. Back, save, share and the next brief are in a bar
 * at the bottom, where a thumb reaches; a thin line at the top shows how far the text is read.
 * One YouTube player for the whole visit of the brief: the video view is the docked player with
 * the parts the brief uses under it.
 */

export interface ArticleEvents {
  onSentenceTap: (sentenceId: string, videoId: string, from: 'body' | 'note') => void;
  onEvidence: (videoId: string, from: 'article' | 'ledger') => void;
  onVideoFull: (videoId: string, from: string) => void;
  onReadDepth: (paragraph: number) => void;
  onWatched: (videoId: string, seconds: number) => void;
  onRange: (r: PlayRange, sentenceId: string | undefined, where: 'sheet' | 'full') => void;
  onReaction: (value: BriefFeedbackValue) => void;
}

export interface EditionArticleProps {
  field: EditionField;
  /** null = still being read. */
  page: MorningPage | null;
  /** The brief could not be read. */
  failed: boolean;
  /** Opened at a video: the video view at once. */
  startVideo: { videoId: string; t: number } | null;
  /** The brief after this one; null = this is the last one to read. */
  next: EditionField | null;
  saved: boolean;
  onBack: () => void;
  onNext: () => void;
  onSave: (to: boolean) => void;
  onShare: () => void;
  /** The text was read to its end. */
  onRead: () => void;
  events: ArticleEvents;
}

/** How often the shown second follows the player (ms). */
const TICK_MS = 500;
/** The room kept between the player (or the screen's edge) and the sentence it plays (px). */
const SENTENCE_GAP = 14;

type Mode = 'read' | 'video';

export function EditionArticle(p: EditionArticleProps): JSX.Element {
  const { page, field, events } = p;
  const rows = useMemo(() => (page ? evidenceRows(page) : []), [page]);
  const numberOf = useMemo(() => new Map(rows.map((r) => [r.videoId, r.n])), [rows]);
  const [target, setTarget] = useState<SourceTarget | null>(null);
  const [mode, setMode] = useState<Mode>('read');
  const player = useRef<SourcePlayerHandle | null>(null);
  const tap = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  /** The sentence a source was opened from and where it was on the screen when touched. */
  const anchor = useRef<{ sid: string; y: number } | null>(null);
  /** Set when the player was just closed: the sentence goes back to where it was. */
  const restore = useRef<{ sid: string; y: number } | null>(null);

  const sentenceEl = (sid: string): HTMLElement | null =>
    scroll.current?.querySelector<HTMLElement>('[data-sid="' + sid + '"]') ?? null;

  const play = useCallback((videoId: string, t: number, sid?: string): void => {
    tap.current += 1;
    if (sid) {
      const el = sentenceEl(sid);
      // the first sentence opened keeps the place to go back to
      if (el && !anchor.current) anchor.current = { sid, y: el.getBoundingClientRect().top };
      else if (el && anchor.current) anchor.current = { sid, y: anchor.current.y };
    }
    setTarget({ videoId, t, key: tap.current, sid });
  }, []);

  // opened at a video: the video view as soon as the brief is here
  const started = useRef(false);
  useEffect(() => {
    if (!page || started.current || !p.startVideo) return;
    started.current = true;
    play(p.startVideo.videoId, p.startVideo.t);
    setMode('video');
  }, [page, p.startVideo, play]);

  // the player has taken room at the top: the sentence it plays is put fully under it, moved no
  // further than needed (a sentence that is already clear of the player keeps its place)
  useLayoutEffect(() => {
    const box = scroll.current;
    if (!box) return;
    if (target === null) {
      const back = restore.current;
      restore.current = null;
      const el = back ? sentenceEl(back.sid) : null;
      if (el && back) box.scrollTop += el.getBoundingClientRect().top - back.y;
      return;
    }
    const a = anchor.current;
    const el = a && target.sid ? sentenceEl(target.sid) : null;
    if (!a || !el) return;
    const view = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const top = view.top + SENTENCE_GAP;
    // where the sentence was, unless that is under the player or runs off the lower edge
    let want = a.y >= view.top ? a.y : top;
    if (want + r.height > view.bottom - SENTENCE_GAP)
      want = Math.max(top, view.bottom - SENTENCE_GAP - r.height);
    box.scrollTop += r.top - want;
    // a new touch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.key]);

  const close = (): void => {
    player.current?.pause();
    restore.current = anchor.current;
    anchor.current = null;
    setTarget(null);
    setMode('read');
  };

  // a brief left part-way in this visit opens where it was left
  const placeKey = field.cell + '|' + (field.date ?? '');
  useLayoutEffect(() => {
    const box = scroll.current;
    if (!box || !page || p.startVideo) return;
    const top = readPlaces()[placeKey];
    if (typeof top === 'number' && top > 0) box.scrollTop = top;
    // once, when the text is first laid out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page !== null]);

  // how far the text is read: a line at the top, moved without drawing the text again
  useEffect(() => {
    const box = scroll.current;
    const line = bar.current;
    if (!box || !line || !page) return undefined;
    let frame = 0;
    const draw = (): void => {
      frame = 0;
      const max = box.scrollHeight - box.clientHeight;
      line.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, box.scrollTop / max) : 1) + ')';
      // read to the end = nothing to come back to
      if (modeRef.current === 'read')
        keepPlace(placeKey, box.scrollTop >= max - 4 ? 0 : box.scrollTop);
    };
    const onScroll = (): void => {
      if (!frame) frame = window.requestAnimationFrame(draw);
    };
    draw();
    box.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      box.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
    // one listener per brief
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const last = useRef(-1);
  const onReadRef = useRef(p.onRead);
  onReadRef.current = p.onRead;
  const text = useMemo(() => (page ? briefText(page) : null), [page]);
  // read = the last paragraph of the whole text (the sections after the core included)
  const everyPara = text ? [...text.core, ...text.note.flatMap((n) => n.paragraphs)] : [];
  last.current = everyPara.length > 0 ? everyPara[everyPara.length - 1]!.index : -1;
  useReadDepth(scroll, page !== null, 0, (n) => {
    events.onReadDepth(n);
    if (n === last.current) onReadRef.current();
  });

  const onRef = useCallback(
    (s: BriefSentence, videoId: string, t: number, from: 'body' | 'note'): void => {
      events.onSentenceTap(s.id, videoId, from);
      play(videoId, t, s.id);
    },
    [events, play]
  );
  const onSource = useCallback(
    (r: EvidenceRow): void => {
      events.onEvidence(r.videoId, 'ledger');
      play(r.videoId, r.ticks[0] ?? 0);
      setMode('video');
    },
    [events, play]
  );
  const toSources = useCallback((): void => {
    const el = scroll.current?.querySelector<HTMLElement>('[data-testid="ed-sources"]');
    const box = scroll.current;
    if (el && box)
      box.scrollTo({
        top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top,
        behavior: 'smooth',
      });
  }, []);

  const row = target ? rows.find((r) => r.videoId === target.videoId) : undefined;

  return (
    <>
      <div className="ed-progress" aria-hidden="true">
        <i ref={bar} data-testid="ed-progress" />
      </div>
      {target && row ? (
        <div className="ed-dock" data-testid="ed-dock">
          <div className="ed-dock-video">
            <YtThumb videoId={target.videoId} first />
            <SourcePlayer
              target={target}
              live
              handle={player}
              onWatched={events.onWatched}
              onRange={(r, sid) =>
                events.onRange(r, sid, modeRef.current === 'video' ? 'full' : 'sheet')
              }
            />
          </div>
          <DockRow
            row={row}
            start={target}
            player={player}
            mode={mode}
            onMode={() => {
              const to: Mode = mode === 'read' ? 'video' : 'read';
              if (to === 'video') events.onVideoFull(target.videoId, 'dock');
              setMode(to);
            }}
            onClose={close}
          />
        </div>
      ) : null}
      <div className="ed-stack">
        <div
          ref={scroll}
          className="ed-scroll"
          data-off={mode === 'video' ? '' : undefined}
          data-testid="ed-article"
        >
          {page && text ? (
            <ArticleBody
              field={field}
              page={page}
              core={text.core}
              note={text.note}
              rows={rows}
              numberOf={numberOf}
              onSid={target?.sid}
              onVideo={target?.videoId}
              onRef={onRef}
              onSource={onSource}
              onSources={toSources}
              next={p.next}
              onNext={p.onNext}
              onReaction={events.onReaction}
            />
          ) : (
            <div className="ed-art-body">
              <div className="ed-art-kicker">
                <b className="ed-num">{field.no}</b>
                <strong>{field.title}</strong>
              </div>
              <h2>{field.headline}</h2>
              <p className="ed-para" role="status">
                {p.failed ? '브리프를 불러오지 못했습니다' : ''}
              </p>
            </div>
          )}
          <div className="ed-art-safe" />
        </div>
        {page && target && row ? (
          <div className="ed-scroll" data-off={mode === 'read' ? '' : undefined}>
            <VideoView
              page={page}
              rows={rows}
              row={row}
              target={target}
              player={player}
              onPlay={play}
            />
            <div className="ed-art-safe" />
          </div>
        ) : null}
      </div>
      <div className="ed-bar" data-testid="ed-bar">
        <button
          type="button"
          className="ed-bar-btn"
          aria-label="뒤로"
          data-testid="ed-back"
          onClick={p.onBack}
        >
          <Chevron back />
        </button>
        <button
          type="button"
          className="ed-bar-btn"
          aria-label={p.saved ? '저장 취소' : '헤드라인 저장'}
          aria-pressed={p.saved}
          data-testid="ed-art-save"
          onClick={() => p.onSave(!p.saved)}
        >
          <SaveIcon />
        </button>
        <button
          type="button"
          className="ed-bar-btn"
          aria-label="카카오톡으로 보내기"
          data-testid="ed-art-share"
          onClick={p.onShare}
        >
          <ShareIcon />
        </button>
        <button type="button" className="ed-bar-next" data-testid="ed-next" onClick={p.onNext}>
          {p.next ? (
            <span>
              다음 <b className="ed-num">{p.next.no}</b> {p.next.title}
            </span>
          ) : (
            <span>오늘 판 끝</span>
          )}
          <Chevron />
        </button>
      </div>
    </>
  );
}

/** Where the player is, read on a timer inside the parts that show it (the text is not drawn again). */
function usePosition(player: { current: SourcePlayerHandle | null }, start: SourceTarget): number {
  const [sec, setSec] = useState(start.t);
  useEffect(() => {
    setSec(start.t);
    const id = window.setInterval(() => {
      const at = player.current?.position();
      if (at != null) setSec((was) => (Math.abs(was - at) >= 0.5 ? at : was));
    }, TICK_MS);
    return () => window.clearInterval(id);
    // a new touch starts at its second
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start.key]);
  return sec;
}

function DockRow(p: {
  row: EvidenceRow;
  start: SourceTarget;
  player: { current: SourcePlayerHandle | null };
  mode: Mode;
  onMode: () => void;
  onClose: () => void;
}): JSX.Element {
  const sec = usePosition(p.player, p.start);
  return (
    <div className="ed-dock-row">
      <button type="button" className="ed-dock-line" onClick={p.onMode}>
        <span className="ed-dock-title">{p.row.title || p.row.channel}</span>
        <span className="ed-dock-at" data-testid="ed-dock-at">
          영상 {p.row.n} · {clock(sec)}
          {p.row.durationSec ? ' / ' + clock(p.row.durationSec) : ''}
          {p.row.channel ? ' · ' + p.row.channel : ''}
        </span>
      </button>
      <button
        type="button"
        className="ed-dock-btn"
        aria-label={p.mode === 'read' ? '이 영상에서 쓰인 부분 보기' : '글로 돌아가기'}
        aria-pressed={p.mode === 'video'}
        data-testid="ed-dock-mode"
        onClick={p.onMode}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          {p.mode === 'read' ? <path d="M4 5h12M4 10h12M4 15h7" /> : <path d="M5 8l5 5 5-5" />}
        </svg>
      </button>
      <button
        type="button"
        className="ed-dock-btn"
        aria-label="영상 닫기"
        data-testid="ed-dock-close"
        onClick={p.onClose}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 5l10 10M15 5L5 15" />
        </svg>
      </button>
    </div>
  );
}

interface BodyProps {
  field: EditionField;
  page: MorningPage;
  core: BriefParagraph[];
  note: Array<{ heading: string; paragraphs: BriefParagraph[] }>;
  rows: EvidenceRow[];
  numberOf: Map<string, number>;
  /** What is playing: the sentence it was opened from, and the video. */
  onSid: string | undefined;
  onVideo: string | undefined;
  onRef: (s: BriefSentence, videoId: string, t: number, from: 'body' | 'note') => void;
  onSource: (r: EvidenceRow) => void;
  onSources: () => void;
  next: EditionField | null;
  onNext: () => void;
  onReaction: (value: BriefFeedbackValue) => void;
}

/** A sentence's sources, one per video (its first second in that video), in the order written. */
function videosOf(s: BriefSentence): Array<{ videoId: string; t: number }> {
  const out: Array<{ videoId: string; t: number }> = [];
  for (const src of s.sources) {
    const had = out.find((x) => x.videoId === src.video_id);
    if (!had) out.push({ videoId: src.video_id, t: src.t });
    else if (src.t > 0 && (had.t === 0 || src.t < had.t)) had.t = src.t;
  }
  return out;
}

const ArticleBody = memo(function ArticleBody(p: BodyProps): JSX.Element {
  const para = (q: BriefParagraph, from: 'body' | 'note'): JSX.Element => (
    <p key={q.index} className="ed-para" data-para={q.index}>
      {q.sentences.map((s, k) => {
        // a paragraph's own sources are drawn once, after its last sentence
        const marks =
          s.scope === 'sentence' || k === q.sentences.length - 1
            ? videosOf(s).filter((src) => p.numberOf.has(src.videoId))
            : [];
        // the last word and the marks are kept on one line: a mark never starts a line by itself
        const cut = marks.length > 0 ? s.text.lastIndexOf(' ') + 1 : s.text.length;
        return (
          <span key={s.id}>
            <span className="ed-sent" data-sid={s.id} data-on={p.onSid === s.id ? '' : undefined}>
              {s.text.slice(0, cut)}
              {marks.length > 0 ? (
                <span className="ed-keep">
                  {s.text.slice(cut)}
                  {marks.map((src) => {
                    const n = p.numberOf.get(src.videoId)!;
                    return (
                      <button
                        key={src.videoId}
                        type="button"
                        className="ed-ref ed-num"
                        data-testid="ed-ref"
                        data-on={p.onSid === s.id && p.onVideo === src.videoId ? '' : undefined}
                        title={'영상 ' + n + (src.t > 0 ? ' ' + clock(src.t) : '') + ' 재생'}
                        onClick={() => p.onRef(s, src.videoId, src.t, from)}
                      >
                        {n}
                      </button>
                    );
                  })}
                </span>
              ) : null}
            </span>{' '}
          </span>
        );
      })}
    </p>
  );
  return (
    <div className="ed-art-body">
      <div className="ed-art-kicker">
        <b className="ed-num">{p.field.no}</b>
        <strong>{p.field.title}</strong>
        <span>
          {shortDate(p.page.seen_date)} · 읽기 {readMinutes(p.page)}분
        </span>
      </div>
      <h2>{p.page.headline}</h2>
      {p.rows.length > 0 ? (
        <button
          type="button"
          className="ed-art-hint"
          data-testid="ed-art-hint"
          onClick={p.onSources}
        >
          <span>
            영상 {p.rows.length}편에서 나온 글입니다. 문장 끝의 숫자<sup className="ed-num">1</sup>
            를 누르면 그 장면이 재생됩니다.
          </span>
          <Chevron />
        </button>
      ) : null}
      {p.core.map((q) => para(q, 'body'))}
      {p.note.map((sec) => (
        <section key={sec.heading}>
          <h3 className="ed-note-h">{sec.heading}</h3>
          {sec.paragraphs.map((q) => para(q, 'note'))}
        </section>
      ))}
      <Reaction value={p.page.feedback ?? null} onPick={p.onReaction} />
      <button type="button" className="ed-next" data-testid="ed-next-card" onClick={p.onNext}>
        {p.next ? (
          <span>
            <small>
              다음 글 · <b className="ed-num">{p.next.no}</b> {p.next.title}
            </small>
            <span>{p.next.headline}</span>
          </span>
        ) : (
          <span>
            <small>오늘 판</small>
            <span>오늘 읽은 것 보기</span>
          </span>
        )}
        <Chevron />
      </button>
      <div className="ed-sources" data-testid="ed-sources">
        <h3>근거 영상 {p.rows.length}편</h3>
        <p>{sourcedLine(p.page)}</p>
        {p.rows.map((r) => (
          <button
            key={r.videoId}
            type="button"
            className="ed-src"
            data-testid="ed-src"
            onClick={() => p.onSource(r)}
          >
            <span className="ed-src-pic">
              <img
                src={thumbUrl(r.videoId, 'mqdefault')}
                alt=""
                width={320}
                height={180}
                decoding="async"
                draggable={false}
              />
            </span>
            <span>
              <span className="ed-src-title">
                <b className="ed-num">{r.n}</b> {r.title}
              </span>
              <span className="ed-src-meta">
                {[
                  r.channel,
                  r.durationSec ? clock(r.durationSec) : '',
                  r.sentences > 0 ? '인용 ' + r.sentences + '문장' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
});

function Reaction(p: {
  value: BriefFeedbackValue | null;
  onPick: (v: BriefFeedbackValue) => void;
}): JSX.Element {
  const [v, setV] = useState(p.value);
  useEffect(() => setV(p.value), [p.value]);
  const pick = (to: BriefFeedbackValue): void => {
    if (v === to) return;
    setV(to);
    p.onPick(to);
  };
  return (
    <div className="ed-react" role="group" aria-label="이 글이 도움이 됐나요">
      <span>이 글이 도움이 됐나요</span>
      <button
        type="button"
        data-testid="ed-react-yes"
        aria-pressed={v === 'useful'}
        onClick={() => pick('useful')}
      >
        도움 됐어요
      </button>
      <button
        type="button"
        data-testid="ed-react-no"
        aria-pressed={v === 'not_useful'}
        onClick={() => pick('not_useful')}
      >
        아니요
      </button>
    </div>
  );
}

function VideoView(p: {
  page: MorningPage;
  rows: EvidenceRow[];
  row: EvidenceRow;
  target: SourceTarget;
  player: { current: SourcePlayerHandle | null };
  onPlay: (videoId: string, t: number, sid?: string) => void;
}): JSX.Element {
  const sec = usePosition(p.player, p.target);
  const parts = useMemo(() => usedParts(p.page, p.row.videoId), [p.page, p.row.videoId]);
  const d = p.row.durationSec;
  // the part being played: the last one at or before the player's second
  let on = -1;
  parts.forEach((x, i) => {
    if (x.t <= sec + 0.5) on = i;
  });
  const at = p.rows.indexOf(p.row);
  const prev = p.rows[at - 1];
  const next = p.rows[at + 1];
  return (
    <div className="ed-vid" data-testid="ed-video">
      <small>
        {['영상 ' + p.row.n, p.row.channel, d ? clock(d) : ''].filter(Boolean).join(' · ')}
      </small>
      <h3>{p.row.title}</h3>
      <div className="ed-vid-top">
        <b>이 글에 쓰인 부분</b>
        <span>{parts.length}곳</span>
      </div>
      {d ? (
        <div className="ed-line" aria-hidden="true">
          <i />
          <s style={{ transform: 'scaleX(' + tickAt(sec, d) + ')' }} />
          {p.row.ticks.map((t) => (
            <u key={t} style={{ left: tickAt(t, d) * 100 + '%' }} />
          ))}
        </div>
      ) : null}
      {parts.map((x, i) => (
        <button
          key={x.sentenceId}
          type="button"
          className="ed-part"
          data-on={i === on ? '' : undefined}
          onClick={() => p.onPlay(p.row.videoId, x.t)}
        >
          <b className="ed-num">{x.t > 0 ? clock(x.t) : '처음'}</b>
          <span>{x.text}</span>
        </button>
      ))}
      <div className="ed-vid-foot">
        <button
          type="button"
          disabled={!prev}
          onClick={() => prev && p.onPlay(prev.videoId, prev.ticks[0] ?? 0)}
        >
          이전 영상
          <span>{prev ? prev.n + ' / ' + p.rows.length : ''}</span>
        </button>
        <button
          type="button"
          disabled={!next}
          onClick={() => next && p.onPlay(next.videoId, next.ticks[0] ?? 0)}
        >
          다음 영상
          <span>{next ? next.n + ' / ' + p.rows.length : ''}</span>
        </button>
      </div>
    </div>
  );
}
