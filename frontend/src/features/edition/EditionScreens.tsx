import { memo, type CSSProperties, type ReactNode } from 'react';

import type { MorningPage } from '@/features/morning-cards/api';
import {
  briefKey,
  citedPlaces,
  clock,
  evidenceRows,
  fullDays,
  minutesLabel,
  readMinutes,
  shortDate,
  sourcedCount,
  tickAt,
  videoSeconds,
  weekOf,
  type EditionField,
  type EvidenceRow,
  type ReadRecord,
} from '@/features/edition/edition-model';
import { BRIEF_PERSONA_COPY, type BriefPersonaView } from '@/features/morning-feed/brief-persona';

/*
 * The edition app's screens other than the article (WO-2026-12-18-edition-app): the cover of one
 * field, the index, the edition's end, the saved headlines and the profile. They only draw what
 * they are given.
 */

/** Headlines longer than this (spaces left out) are set one size smaller. */
const LONG_HEADLINE = 30;

/** Rows held for a brief that is not here yet (most briefs have five videos). */
const WAIT_ROWS = [0, 1, 2, 3, 4];

export type FieldState = 'read' | 'now' | 'new' | 'none';

export function Segments(p: { states: FieldState[]; all?: boolean }): JSX.Element {
  return (
    <div className="ed-seg" data-all={p.all ? '' : undefined} aria-hidden="true">
      {p.states.map((s, i) => (
        <i key={i} data-s={s} />
      ))}
    </div>
  );
}

export interface CoverProps {
  field: EditionField;
  /** undefined = not read from the server yet. */
  page: MorningPage | undefined;
  saved: boolean;
  onRead: (field: EditionField) => void;
  onVideo: (field: EditionField, row: EvidenceRow) => void;
  onShare: (field: EditionField) => void;
  onSave: (field: EditionField, to: boolean) => void;
}

/** One field's cover: how long its videos are against how long the brief reads, and its headline. */
export const Cover = memo(function Cover(p: CoverProps): JSX.Element {
  const { field, page } = p;
  const rows = page ? evidenceRows(page) : [];
  const total = page ? videoSeconds(page) : null;
  const count = page ? sourcedCount(page) : null;
  const places = citedPlaces(rows);
  const long = (field.headline ?? '').replace(/\s/g, '').length > LONG_HEADLINE;
  return (
    <section className="ed-page" data-testid="ed-cover" data-cell={field.cell}>
      <div className="ed-page-in">
        {page ? (
          <div className="ed-condense">
            <div className="ed-condense-from">
              <small>{total !== null ? '영상 ' + rows.length + '편' : '영상'}</small>
              <span className="ed-num" data-plain={total === null ? '' : undefined}>
                {total !== null ? minutesLabel(total) : rows.length + '편'}
              </span>
            </div>
            <svg width="56" height="24" viewBox="0 0 56 24" fill="none" aria-hidden="true">
              <path
                d="M2 12h50M42 3l10 9-10 9"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="ed-condense-to">
              <small>읽기</small>
              <span className="ed-num">
                {readMinutes(page)}
                <em>분</em>
              </span>
            </div>
          </div>
        ) : (
          <div className="ed-condense" data-wait="" aria-hidden="true">
            <div className="ed-condense-from">
              <small>&nbsp;</small>
              <span className="ed-num">&nbsp;</span>
            </div>
            <div className="ed-condense-to">
              <small>&nbsp;</small>
              <span className="ed-num">&nbsp;</span>
            </div>
          </div>
        )}
        {!page ? (
          <>
            <div className="ed-rows" aria-hidden="true">
              {WAIT_ROWS.map((k) => (
                <div key={k} className="ed-row" />
              ))}
            </div>
            <div className="ed-rows-note" data-wait="">
              &nbsp;
            </div>
          </>
        ) : null}
        {rows.length > 0 ? (
          <>
            <div className="ed-rows">
              {rows.map((r) => (
                <button
                  key={r.videoId}
                  type="button"
                  className="ed-row"
                  title={r.title}
                  onClick={() => p.onVideo(field, r)}
                >
                  <b className="ed-num">{r.n}</b>
                  <span className="ed-row-name">{r.channel || r.title}</span>
                  <span className="ed-row-bar">
                    {r.durationSec ? (
                      <>
                        <i style={{ width: r.share * 100 + '%' }} />
                        {r.ticks.map((t) => (
                          <u
                            key={t}
                            style={{ left: tickAt(t, r.durationSec!) * r.share * 100 + '%' }}
                          />
                        ))}
                      </>
                    ) : (
                      <em>{r.sentences > 0 ? '인용 ' + r.sentences + '문장' : ''}</em>
                    )}
                  </span>
                  <span className="ed-row-len ed-num">
                    {r.durationSec ? clock(r.durationSec) : ''}
                  </span>
                </button>
              ))}
            </div>
            {places > 0 ? (
              <div className="ed-rows-note">글에 쓰인 {places}곳 · 누르면 그 장면부터 재생</div>
            ) : null}
          </>
        ) : null}
        <button
          type="button"
          className="ed-headline"
          data-long={long ? '' : undefined}
          data-testid="ed-headline"
          aria-label={'브리프 읽기: ' + (field.headline ?? '')}
          onClick={() => p.onRead(field)}
        >
          <h2>{field.headline}</h2>
        </button>
        <div className="ed-cover-foot">
          <span className="ed-num">{shortDate(field.date)}</span>
          {count && count.sentences > 0 ? (
            <span className="ed-stamp">
              출처
              <b className="ed-num">
                {count.sourced} / {count.sentences}
              </b>
            </span>
          ) : null}
        </div>
        <div className="ed-cta">
          <button
            type="button"
            className="ed-cta-read"
            data-testid="ed-read"
            onClick={() => p.onRead(field)}
          >
            브리프 읽기
            <span className="ed-num" aria-hidden="true">
              →
            </span>
          </button>
          <button
            type="button"
            className="ed-icon"
            aria-label="카카오톡으로 보내기"
            data-testid="ed-share"
            onClick={() => p.onShare(field)}
          >
            <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <path d="M11 3.5c-4.4 0-8 2.8-8 6.3 0 2.2 1.4 4.1 3.6 5.2L6 18.5l3.5-2.5c.5.1 1 .1 1.5.1 4.4 0 8-2.8 8-6.3s-3.6-6.3-8-6.3z" />
            </svg>
          </button>
          <button
            type="button"
            className="ed-icon"
            aria-label={p.saved ? '저장 취소' : '헤드라인 저장'}
            aria-pressed={p.saved}
            data-testid="ed-save"
            onClick={() => p.onSave(field, !p.saved)}
          >
            <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <path d="M6 3.5h10v15l-5-3.6-5 3.6z" />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
});

export function IndexScreen(p: {
  fields: EditionField[];
  states: FieldState[];
  today: string;
  readCount: number;
  openCount: number;
  videoCount: (field: EditionField) => number | null;
  onOpen: (field: EditionField) => void;
  onEnd: () => void;
}): JSX.Element {
  return (
    <>
      <div className="ed-head">
        <h1>오늘의 {p.fields.length}분야</h1>
        <button type="button" className="ed-head-meta ed-num" onClick={p.onEnd}>
          {p.readCount} / {p.openCount} 읽음 →
        </button>
      </div>
      <div className="ed-scroll">
        <div className="ed-list" data-testid="ed-index">
          {p.fields.map((f, i) => {
            const n = p.videoCount(f);
            const s = p.states[i]!;
            return (
              <button
                key={f.cell}
                type="button"
                className="ed-item"
                data-s={s}
                disabled={f.date === null}
                onClick={() => p.onOpen(f)}
              >
                <b className="ed-num">{f.no}</b>
                <span>
                  <span className="ed-item-top">
                    <span className="ed-item-name">{f.title}</span>
                    <span className="ed-item-meta ed-num">
                      {[
                        n !== null ? '영상 ' + n + '편' : '',
                        f.date && f.date !== p.today ? shortDate(f.date) : '',
                        s === 'read' ? '읽음' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="ed-item-hl">{f.headline ?? '아직 브리프가 없습니다'}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** Seven days as bars, each as full as the share of that day's fields that were read. */
export function Week(p: { record: ReadRecord; today: string }): JSX.Element {
  const week = weekOf(p.record, p.today);
  return (
    <>
      <div className="ed-week-top">
        이번 주<span className="ed-num">{fullDays(week)}일 완독</span>
      </div>
      <div className="ed-week">
        {week.map((d) => (
          <div
            key={d.day}
            data-full={d.share >= 1 ? '' : undefined}
            data-today={d.today ? '' : undefined}
          >
            <i style={{ '--ed-share': d.share } as CSSProperties} />
            {d.label}
          </div>
        ))}
      </div>
    </>
  );
}

export function EndScreen(p: {
  today: string;
  record: ReadRecord;
  readCount: number;
  openCount: number;
  /** Lengths of every brief's videos together and the videos' number; null while any is unknown. */
  totals: { videos: number; seconds: number | null; readMin: number } | null;
  states: FieldState[];
  onBack: () => void;
  onContinue: () => void;
  onIndex: () => void;
}): JSX.Element {
  const done = p.openCount > 0 && p.readCount >= p.openCount;
  return (
    <>
      <div className="ed-art-head">
        <button type="button" className="ed-back" onClick={p.onBack}>
          <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
            <path d="M8 2L2 8l6 6" />
          </svg>
          <span className="ed-sr">뒤로</span>
          오늘 판
        </button>
        <span className="ed-head-meta ed-num">{shortDate(p.today)}</span>
      </div>
      <Segments states={p.states} all={done} />
      <div className="ed-end" data-testid="ed-end">
        <div className="ed-end-in">
          <div className="ed-end-say">
            {done ? '오늘 판을 다 읽었습니다' : '오늘 판을 읽는 중입니다'}
          </div>
          <div className="ed-end-big">
            <b className="ed-num">
              {p.readCount}
              <i>/</i>
              {p.openCount}
            </b>
            <span>분야</span>
          </div>
          {p.totals ? (
            <div className="ed-end-sum">
              <div>
                <small>영상 {p.totals.videos}편</small>
                {p.totals.seconds !== null ? (
                  <span className="ed-num">{minutesLabel(p.totals.seconds)}</span>
                ) : null}
              </div>
              <svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true">
                <path d="M2 8h22M18 3l6 5-6 5" />
              </svg>
              <div>
                <small>읽기</small>
                <span className="ed-num">{p.totals.readMin}분</span>
              </div>
            </div>
          ) : null}
          <Week record={p.record} today={p.today} />
          <div className="ed-end-foot">
            {done ? (
              <div className="ed-end-next">
                다음 판<b>내일</b>
              </div>
            ) : (
              <button type="button" className="ed-cta-read" onClick={p.onContinue}>
                이어서 읽기
                <span className="ed-num" aria-hidden="true">
                  →
                </span>
              </button>
            )}
            <button type="button" className="ed-end-again" onClick={p.onIndex}>
              오늘 판 목차
              <span className="ed-num">→</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export interface SavedRow {
  cell: string;
  date: string;
  title: string;
  /** null = not read from the server yet. */
  headline: string | null;
  saved: boolean;
}

export function SavedScreen(p: {
  rows: SavedRow[];
  loading: boolean;
  today: string;
  onOpen: (row: SavedRow) => void;
  onSave: (row: SavedRow, to: boolean) => void;
}): JSX.Element {
  const n = p.rows.filter((r) => r.saved).length;
  return (
    <>
      <div className="ed-head">
        <h1>저장</h1>
        <span className="ed-head-meta ed-num">{p.loading ? '' : n}</span>
      </div>
      <div className="ed-scroll">
        <div className="ed-list" data-testid="ed-saved">
          {!p.loading && p.rows.length === 0 ? (
            <p className="ed-empty">표지에서 책갈피를 누른 헤드라인이 여기에 모입니다.</p>
          ) : null}
          {p.rows.map((r) => (
            <div
              key={briefKey(r.cell, r.date)}
              className="ed-item"
              data-s={r.saved ? 'new' : 'read'}
            >
              <button
                type="button"
                className="ed-mark"
                aria-label={r.saved ? '저장 취소' : '헤드라인 저장'}
                aria-pressed={r.saved}
                onClick={() => p.onSave(r, !r.saved)}
              >
                <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                  <path d="M6 3.5h10v15l-5-3.6-5 3.6z" />
                </svg>
              </button>
              <button type="button" disabled={r.headline === null} onClick={() => p.onOpen(r)}>
                <span className="ed-item-top">
                  <span className="ed-item-name">{r.title}</span>
                  <span className="ed-item-meta ed-num">{shortDate(r.date)}</span>
                </span>
                <span className="ed-item-hl" style={{ display: 'block' }}>
                  {r.headline ?? ''}
                </span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function MeScreen(p: {
  name: string;
  email: string;
  persona: BriefPersonaView | undefined;
  record: ReadRecord;
  today: string;
  extra?: ReactNode;
  onLogout: () => void;
}): JSX.Element {
  const letters = 'ABC';
  return (
    <div className="ed-scroll">
      <div className="ed-me" data-testid="ed-me">
        <div className="ed-me-who">
          <div className="ed-me-mark" aria-hidden="true">
            {(p.name || p.email || 'I').slice(0, 1).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <h1>{p.name || '내 계정'}</h1>
            <p>{p.email}</p>
          </div>
        </div>
        {p.persona ? (
          <>
            <div className="ed-sec">{BRIEF_PERSONA_COPY.title}</div>
            <p className="ed-sec-note">{BRIEF_PERSONA_COPY.note}</p>
            <div className="ed-opts">
              {BRIEF_PERSONA_COPY.options.map((o, i) => (
                <button
                  key={o.value}
                  type="button"
                  className="ed-opt"
                  aria-pressed={p.persona!.value === o.value}
                  disabled={p.persona!.busy}
                  onClick={() => p.persona!.onPick(o.value)}
                >
                  <b className="ed-num">{letters[i]}</b>
                  <span>
                    <strong>{o.label}</strong>
                    <small>{o.description}</small>
                  </span>
                  <i />
                </button>
              ))}
            </div>
          </>
        ) : null}
        <div className="ed-sec">내 기록 (이 기기)</div>
        <Week record={p.record} today={p.today} />
        <div className="ed-stats">
          <div>
            <small>지금까지 읽은 글</small>
            <b className="ed-num">
              {p.record.keys.length}
              <em> 편</em>
            </b>
          </div>
          <div>
            <small>읽은 날</small>
            <b className="ed-num">
              {Object.values(p.record.days).filter((d) => d.cells.length > 0).length}
              <em> 일</em>
            </b>
          </div>
        </div>
        {p.extra ? <div className="ed-me-extra">{p.extra}</div> : null}
        <button type="button" className="ed-logout" onClick={p.onLogout}>
          로그아웃
        </button>
      </div>
    </div>
  );
}
