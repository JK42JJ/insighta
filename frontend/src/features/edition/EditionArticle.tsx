import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { BriefFeedbackValue, MorningPage } from '@/features/morning-cards/api';
import {
  clock,
  evidenceRows,
  readMinutes,
  shortDate,
  sourcedCount,
  tickAt,
  type EditionField,
  type EvidenceRow,
} from '@/features/edition/edition-model';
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
 * One brief (WO-2026-12-18-edition-app): the article on paper, its evidence, every sentence's
 * source as a chip that plays that second in the player docked above the text, the same player
 * opened out as the video view, the source ledger and the next brief. One YouTube player for the
 * whole visit of the article: the video view is the docked player with another list under it, so
 * going between the two never loads a video again.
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
  /** Opened at a video (from the cover's evidence rows): the video view at once. */
  startVideo: { videoId: string; t: number } | null;
  /** The brief after this one; null = this is the last one to read. */
  next: EditionField | null;
  onBack: () => void;
  onNext: () => void;
  /** The text was read to its end. */
  onRead: () => void;
  events: ArticleEvents;
}

/** How often the shown second follows the player (ms). */
const TICK_MS = 500;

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
  const dock = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const play = useCallback((videoId: string, t: number, sid?: string): void => {
    tap.current += 1;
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

  // the dock takes room above the text: the text keeps its place on the screen
  const docked = target !== null;
  const wasDocked = useRef(false);
  useLayoutEffect(() => {
    if (docked === wasDocked.current) return;
    wasDocked.current = docked;
    const box = scroll.current;
    const h = dock.current?.offsetHeight ?? 0;
    if (box && docked && h > 0) box.scrollTop += h;
  }, [docked]);

  const close = (): void => {
    const box = scroll.current;
    const h = dock.current?.offsetHeight ?? 0;
    player.current?.pause();
    setTarget(null);
    setMode('read');
    if (box && h > 0) box.scrollTop = Math.max(0, box.scrollTop - h);
  };

  const last = useRef(-1);
  const onReadRef = useRef(p.onRead);
  onReadRef.current = p.onRead;
  const text = useMemo(() => (page ? briefText(page) : null), [page]);
  last.current = text && text.core.length > 0 ? text.core[text.core.length - 1]!.index : -1;
  useReadDepth(scroll, page !== null, 0, (n) => {
    events.onReadDepth(n);
    if (n === last.current) onReadRef.current();
  });

  const onCite = useCallback(
    (s: BriefSentence, videoId: string, t: number, from: 'body' | 'note'): void => {
      events.onSentenceTap(s.id, videoId, from);
      play(videoId, t, s.id);
    },
    [events, play]
  );
  const onStrip = useCallback(
    (r: EvidenceRow, from: 'article' | 'ledger'): void => {
      events.onEvidence(r.videoId, from);
      play(r.videoId, r.ticks[0] ?? 0);
      if (from === 'ledger') setMode('video');
    },
    [events, play]
  );

  const row = target ? rows.find((r) => r.videoId === target.videoId) : undefined;
  const meta = [shortDate(field.date), page ? '읽기 ' + readMinutes(page) + '분' : '']
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <header className="ed-art-head">
        <button type="button" className="ed-back" onClick={p.onBack}>
          <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
            <path d="M8 2L2 8l6 6" />
          </svg>
          <span className="ed-sr">뒤로</span>
          <b className="ed-num">{field.no}</b>
          {field.title}
        </button>
        <span className="ed-art-meta ed-num">{meta}</span>
      </header>
      {target && row ? (
        <div ref={dock} className="ed-dock" data-testid="ed-dock">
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
              page={page}
              core={text.core}
              note={text.note}
              rows={rows}
              numberOf={numberOf}
              onSid={target?.sid}
              onVideo={target?.videoId}
              onAt={target?.t}
              onCite={onCite}
              onStrip={onStrip}
              next={p.next}
              onNext={p.onNext}
              onReaction={events.onReaction}
            />
          ) : (
            <div className="ed-art-body">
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
              onRead={() => setMode('read')}
            />
            <div className="ed-art-safe" />
          </div>
        ) : null}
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
    // a new tap starts at its second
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
        <span className="ed-dock-at ed-num" data-testid="ed-dock-at">
          {p.row.n} ▸ {clock(sec)}
          {p.row.durationSec ? <span> / {clock(p.row.durationSec)}</span> : null}
        </span>
        <span className="ed-dock-title">
          {[p.row.channel, p.row.title].filter(Boolean).join(' · ')}
        </span>
      </button>
      <button
        type="button"
        className="ed-dock-btn"
        aria-label={p.mode === 'read' ? '영상 화면으로' : '기사로'}
        aria-pressed={p.mode === 'video'}
        data-testid="ed-dock-mode"
        onClick={p.onMode}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          {p.mode === 'read' ? (
            <path d="M11 3h4v4M7 15H3v-4M15 3l-5 5M3 15l5-5" />
          ) : (
            <path d="M3 4h12M3 9h12M3 14h8" />
          )}
        </svg>
      </button>
      <button
        type="button"
        className="ed-dock-btn"
        aria-label="영상 닫기"
        data-testid="ed-dock-close"
        onClick={p.onClose}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M4 4l10 10M14 4L4 14" />
        </svg>
      </button>
    </div>
  );
}

interface BodyProps {
  page: MorningPage;
  core: BriefParagraph[];
  note: Array<{ heading: string; paragraphs: BriefParagraph[] }>;
  rows: EvidenceRow[];
  numberOf: Map<string, number>;
  /** What is playing: the sentence, or the video and second when no sentence opened it. */
  onSid: string | undefined;
  onVideo: string | undefined;
  onAt: number | undefined;
  onCite: (s: BriefSentence, videoId: string, t: number, from: 'body' | 'note') => void;
  onStrip: (r: EvidenceRow, from: 'article' | 'ledger') => void;
  next: EditionField | null;
  onNext: () => void;
  onReaction: (value: BriefFeedbackValue) => void;
}

const ArticleBody = memo(function ArticleBody(p: BodyProps): JSX.Element {
  const count = sourcedCount(p.page);
  const places = p.rows.reduce((a, r) => a + r.sentences, 0);
  const para = (q: BriefParagraph, from: 'body' | 'note'): JSX.Element => (
    <p key={q.index} className="ed-para" data-para={q.index}>
      {q.sentences.map((s, k) => (
        <span key={s.id}>
          <span className="ed-sent" data-sid={s.id} data-on={p.onSid === s.id ? '' : undefined}>
            {s.text}
          </span>
          {/* a paragraph's own sources are drawn once, after its last sentence */}
          {s.scope === 'sentence' || k === q.sentences.length - 1
            ? s.sources.map((src) => {
                const n = p.numberOf.get(src.video_id);
                if (n === undefined) return null;
                const on =
                  p.onVideo === src.video_id && p.onAt === src.t && (!p.onSid || p.onSid === s.id);
                return (
                  <button
                    key={src.video_id + '|' + src.t}
                    type="button"
                    className="ed-cite ed-num"
                    data-on={on ? '' : undefined}
                    title="출처 영상 재생"
                    onClick={() => p.onCite(s, src.video_id, src.t, from)}
                  >
                    {n}
                    {src.t > 0 ? ' ▸ ' + clock(src.t) : ''}
                  </button>
                );
              })
            : null}{' '}
        </span>
      ))}
    </p>
  );
  return (
    <div className="ed-art-body">
      <h2>{p.page.headline}</h2>
      <div className="ed-ev">
        <div className="ed-ev-top">
          <b>근거</b>
          <span className="ed-num">
            영상 {p.rows.length}편{places > 0 ? ' · 인용 ' + places + '곳' : ''}
          </span>
        </div>
        <div className="ed-ev-strip">
          {p.rows.map((r) => (
            <button
              key={r.videoId}
              type="button"
              className="ed-ev-cell"
              aria-pressed={p.onVideo === r.videoId}
              title={r.title}
              onClick={() => p.onStrip(r, 'article')}
            >
              <span className="ed-ev-pic">
                <img
                  src={thumbUrl(r.videoId, 'mqdefault')}
                  alt=""
                  width={320}
                  height={180}
                  decoding="async"
                  draggable={false}
                />
              </span>
              <span className="ed-ev-name">
                <b className="ed-num">{r.n}</b> {r.channel}
              </span>
            </button>
          ))}
        </div>
      </div>
      {p.core.map((q) => para(q, 'body'))}
      {p.note.map((sec) => (
        <section key={sec.heading}>
          <h3 className="ed-note-h">{sec.heading}</h3>
          {sec.paragraphs.map((q) => para(q, 'note'))}
        </section>
      ))}
      <div className="ed-ledger" data-testid="ed-ledger">
        <div className="ed-ledger-top">
          <div>
            <small>출처 장부</small>
            <p>
              {count.sourced === count.sentences
                ? '이 글의 문장 ' + count.sentences + '개에 모두 영상 출처가 있습니다'
                : '이 글의 문장 ' +
                  count.sentences +
                  '개 가운데 ' +
                  count.sourced +
                  '개에 영상 출처가 있습니다'}
            </p>
          </div>
          <div className="ed-seal" aria-hidden="true">
            출처
            <b className="ed-num">
              {count.sourced}/{count.sentences}
            </b>
          </div>
        </div>
        <div className="ed-ledger-rows">
          {p.rows.map((r) => (
            <button
              key={r.videoId}
              type="button"
              className="ed-ledger-row"
              onClick={() => p.onStrip(r, 'ledger')}
            >
              <b className="ed-num">{r.n}</b>
              <span>{r.channel || r.title}</span>
              <em className="ed-num">{r.sentences > 0 ? r.sentences + '문장' : '인용 없음'}</em>
            </button>
          ))}
        </div>
      </div>
      <Reaction value={p.page.feedback ?? null} onPick={p.onReaction} />
      <button type="button" className="ed-next" data-testid="ed-next" onClick={p.onNext}>
        {p.next ? (
          <>
            <b className="ed-num">{p.next.no}</b>
            <span>
              <small>다음 글 · {p.next.title}</small>
              <span>{p.next.headline}</span>
            </span>
          </>
        ) : (
          <>
            <b className="ed-num">끝</b>
            <span>
              <small>오늘 판</small>
              <span>오늘 읽은 것 보기</span>
            </span>
          </>
        )}
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M3 9h12M10 4l5 5-5 5" />
        </svg>
      </button>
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
    <div className="ed-react" role="group" aria-label="이 브리프는 어땠나요">
      <button
        type="button"
        data-testid="ed-react-yes"
        aria-pressed={v === 'useful'}
        onClick={() => pick('useful')}
      >
        도움이 됐어요
      </button>
      <button
        type="button"
        data-testid="ed-react-no"
        aria-pressed={v === 'not_useful'}
        onClick={() => pick('not_useful')}
      >
        별로예요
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
  onRead: () => void;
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
      <small>{[p.row.channel, d ? clock(d) : ''].filter(Boolean).join(' · ')}</small>
      <h3>{p.row.title}</h3>
      <div className="ed-vid-top">
        <b>이 글에 쓰인 부분</b>
        <span className="ed-num">
          {parts.length}곳{d ? ' / ' + clock(d) : ''}
        </span>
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
          onClick={() => p.onPlay(p.row.videoId, x.t, x.sentenceId)}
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
          <span className="ed-num">{prev ? prev.n + ' / ' + p.rows.length : ''}</span>
        </button>
        <button
          type="button"
          disabled={!next}
          onClick={() => next && p.onPlay(next.videoId, next.ticks[0] ?? 0)}
        >
          다음 영상
          <span className="ed-num">{next ? next.n + ' / ' + p.rows.length : ''}</span>
        </button>
      </div>
      <button type="button" className="ed-end-again" onClick={p.onRead}>
        기사로 돌아가기
        <span className="ed-num">→</span>
      </button>
    </div>
  );
}
