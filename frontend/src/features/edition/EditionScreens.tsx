import { memo, useState, type CSSProperties, type ReactNode } from 'react';

import type { MorningPage } from '@/features/morning-cards/api';
import {
  briefKey,
  fullDays,
  factsOf,
  minutesLabel,
  personaResultText,
  shortDate,
  sourcedLine,
  weekOf,
  type EditionField,
  type ReadRecord,
} from '@/features/edition/edition-model';
import { BRIEF_PERSONA_COPY, type BriefPersonaView } from '@/features/morning-feed/brief-persona';

/*
 * The edition app's screens other than the brief (WO-2026-12-18-edition-app; laid out again from
 * the reader scenarios of WO-2026-12-19-edition-usability): the cover of one field, the index, the
 * edition's end, the saved headlines and the profile. They only draw what they are given.
 */

/** Headlines longer than this (spaces left out) are set one size smaller. */
const LONG_HEADLINE = 30;

export type FieldState = 'read' | 'now' | 'new' | 'none';

export function Segments(p: { states: FieldState[] }): JSX.Element {
  return (
    <div className="ed-seg" aria-hidden="true">
      {p.states.map((s, i) => (
        <i key={i} data-s={s} />
      ))}
    </div>
  );
}

const ICON_SHARE =
  'M11 3.5c-4.4 0-8 2.8-8 6.3 0 2.2 1.4 4.1 3.6 5.2L6 18.5l3.5-2.5c.5.1 1 .1 1.5.1 4.4 0 8-2.8 8-6.3s-3.6-6.3-8-6.3z';
const ICON_SAVE = 'M6 3.5h10v15l-5-3.6-5 3.6z';

export function ShareIcon(): JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d={ICON_SHARE} />
    </svg>
  );
}
export function SaveIcon(): JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d={ICON_SAVE} />
    </svg>
  );
}
export function Chevron(p: { back?: boolean }): JSX.Element {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
      <path d={p.back ? 'M8 2L2 8l6 6' : 'M2 2l6 6-6 6'} />
    </svg>
  );
}

export interface CoverProps {
  field: EditionField;
  /** 'YYYY-MM-DD': a brief of another day says so. */
  today: string;
  /** undefined = not read from the server yet. */
  page: MorningPage | undefined;
  read: boolean;
  /** Left part-way in this visit: it opens where it was left. */
  partway: boolean;
  saved: boolean;
  onRead: (field: EditionField) => void;
  onShare: (field: EditionField) => void;
  onSave: (field: EditionField, to: boolean) => void;
}

/**
 * One field's cover: the headline first and largest, one line of what it was made from, and the
 * actions in the lower part of the screen. It holds no picture.
 */
export const Cover = memo(function Cover(p: CoverProps): JSX.Element {
  const { field, page } = p;
  const long = (field.headline ?? '').replace(/\s/g, '').length > LONG_HEADLINE;
  const facts = page ? factsOf(page) : null;
  return (
    <section className="ed-page" data-testid="ed-cover" data-cell={field.cell}>
      <div className="ed-page-in">
        <div className="ed-kicker">
          <b className="ed-num">{field.no}</b>
          {field.title}
          {field.date && field.date !== p.today ? <span>{shortDate(field.date)} 발행</span> : null}
        </div>
        <button
          type="button"
          className="ed-headline"
          data-long={long ? '' : undefined}
          data-testid="ed-headline"
          onClick={() => p.onRead(field)}
        >
          <h2>{field.headline}</h2>
        </button>
        {facts ? (
          <p className="ed-facts" data-testid="ed-facts">
            <b>{facts.videos}</b>을 <b>{facts.read}</b>에 읽습니다.
            <br />
            {sourcedLine(page!)}
          </p>
        ) : (
          <p className="ed-facts" data-wait="" aria-hidden="true">
            &nbsp;
            <br />
            &nbsp;
          </p>
        )}
        <div className="ed-cta">
          <button
            type="button"
            className="ed-cta-read"
            data-testid="ed-read"
            onClick={() => p.onRead(field)}
          >
            {p.read ? '다시 읽기' : p.partway ? '이어 읽기' : '읽기'}
          </button>
          <button
            type="button"
            className="ed-icon"
            aria-label="카카오톡으로 보내기"
            data-testid="ed-share"
            onClick={() => p.onShare(field)}
          >
            <ShareIcon />
          </button>
          <button
            type="button"
            className="ed-icon"
            aria-label={p.saved ? '저장 취소' : '헤드라인 저장'}
            aria-pressed={p.saved}
            data-testid="ed-save"
            onClick={() => p.onSave(field, !p.saved)}
          >
            <SaveIcon />
          </button>
        </div>
      </div>
    </section>
  );
});

/** Under the covers: the field before, where the reader is among the fields, and the field after by name. */
export function Turn(p: {
  states: FieldState[];
  prev: EditionField | null;
  next: EditionField | null;
  onGo: (field: EditionField) => void;
}): JSX.Element {
  return (
    <div className="ed-turn" data-testid="ed-turn">
      <button
        type="button"
        className="ed-turn-prev"
        aria-label={p.prev ? '이전 분야: ' + p.prev.title : '이전 분야 없음'}
        disabled={!p.prev}
        onClick={() => p.prev && p.onGo(p.prev)}
      >
        <Chevron back />
      </button>
      <Segments states={p.states} />
      <button
        type="button"
        className="ed-turn-next"
        data-testid="ed-turn-next"
        disabled={!p.next}
        onClick={() => p.next && p.onGo(p.next)}
      >
        <span>{p.next ? p.next.title : '마지막 분야'}</span>
        <Chevron />
      </button>
    </div>
  );
}

export function IndexScreen(p: {
  fields: EditionField[];
  states: FieldState[];
  today: string;
  readCount: number;
  openCount: number;
  onOpen: (field: EditionField) => void;
  onEnd: () => void;
}): JSX.Element {
  return (
    <>
      <div className="ed-head">
        <h1>오늘의 {p.fields.length}분야</h1>
        <button type="button" className="ed-head-meta" onClick={p.onEnd}>
          {p.readCount} / {p.openCount} 읽음
        </button>
      </div>
      <div className="ed-scroll">
        <div className="ed-list" data-testid="ed-index">
          {p.fields.map((f, i) => {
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
                    <span className="ed-item-meta">
                      {[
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
        최근 7일
        <span>{fullDays(week)}일 모두 읽음</span>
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
  /** The videos of every brief and their lengths together; null while a brief is not read yet. */
  totals: { videos: number; seconds: number | null; readMin: number } | null;
  onBack: () => void;
  onContinue: () => void;
  onIndex: () => void;
}): JSX.Element {
  const done = p.openCount > 0 && p.readCount >= p.openCount;
  return (
    <>
      <div className="ed-progress" />
      <div className="ed-end" data-testid="ed-end">
        <div className="ed-end-in">
          <div className="ed-end-say">
            {shortDate(p.today)} · {done ? '오늘 판을 다 읽었습니다' : '오늘 판을 읽는 중입니다'}
          </div>
          <div className="ed-end-big">
            <b>
              {p.readCount}
              <i> / </i>
              {p.openCount}
            </b>
            <span>분야</span>
          </div>
          {p.totals ? (
            <p className="ed-end-sum" data-testid="ed-end-sum">
              오늘 판은{' '}
              <b>
                영상 {p.totals.videos}편
                {p.totals.seconds !== null ? ' · ' + minutesLabel(p.totals.seconds) : ''}
              </b>
              을 <b>{p.totals.readMin}분</b>에 읽도록 줄인 것입니다.
            </p>
          ) : null}
          <Week record={p.record} today={p.today} />
          <div className="ed-end-foot">
            {done ? <p className="ed-end-next">다음 판은 내일 나옵니다.</p> : null}
            <button type="button" className="ed-end-again" onClick={p.onIndex}>
              오늘 판 목차
              <Chevron />
            </button>
          </div>
        </div>
      </div>
      <div className="ed-bar">
        <button
          type="button"
          className="ed-bar-btn"
          aria-label="뒤로"
          data-testid="ed-back"
          onClick={p.onBack}
        >
          <Chevron back />
        </button>
        {done ? null : (
          <button
            type="button"
            className="ed-bar-next"
            data-testid="ed-continue"
            onClick={p.onContinue}
          >
            <span>이어서 읽기</span>
            <Chevron />
          </button>
        )}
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
  onOpen: (row: SavedRow) => void;
  onSave: (row: SavedRow, to: boolean) => void;
}): JSX.Element {
  const n = p.rows.filter((r) => r.saved).length;
  return (
    <>
      <div className="ed-head">
        <h1>저장</h1>
        <span className="ed-head-meta">{p.loading ? '' : n + '개'}</span>
      </div>
      <div className="ed-scroll">
        <div className="ed-list" data-testid="ed-saved">
          {!p.loading && p.rows.length === 0 ? (
            <p className="ed-empty">표지나 글에서 책갈피를 누른 헤드라인이 여기에 모입니다.</p>
          ) : null}
          {p.rows.map((r) => (
            <div key={briefKey(r.cell, r.date)} className="ed-item">
              <button
                type="button"
                className="ed-mark"
                aria-label={r.saved ? '저장 취소' : '헤드라인 저장'}
                aria-pressed={r.saved}
                onClick={() => p.onSave(r, !r.saved)}
              >
                <SaveIcon />
              </button>
              <button type="button" disabled={r.headline === null} onClick={() => p.onOpen(r)}>
                <span className="ed-item-top">
                  <span className="ed-item-name">{r.title}</span>
                  <span className="ed-item-meta">{shortDate(r.date)}</span>
                </span>
                <span className="ed-item-hl">{r.headline ?? ''}</span>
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
  /** Opens the screen that makes a persona of the reader's own. */
  onAddPersona: () => void;
  onLogout: () => void;
}): JSX.Element {
  /** The reader's own persona whose removal is being asked about. */
  const [asking, setAsking] = useState<string | null>(null);
  /** Why a removal did not happen; '' while there is nothing to say. */
  const [said, setSaid] = useState('');
  const custom = p.persona?.custom;
  const own = new Set((custom?.own ?? []).map((o) => o.value));
  return (
    <div className="ed-scroll">
      <div className="ed-me" data-testid="ed-me">
        <div className="ed-me-who">
          <h1>{p.name || '내 계정'}</h1>
          <p>{p.email}</p>
        </div>
        {p.persona ? (
          <>
            <div className="ed-sec">{BRIEF_PERSONA_COPY.title}</div>
            <p className="ed-sec-note">{BRIEF_PERSONA_COPY.note}</p>
            <div className="ed-opts" data-testid="ed-personas">
              {/* the server's list: the three shared ones, then the reader's own */}
              {p.persona.options.map((o) => (
                <div key={o.value} className="ed-opt-row">
                  <button
                    type="button"
                    className="ed-opt"
                    aria-pressed={p.persona!.value === o.value}
                    disabled={p.persona!.busy}
                    onClick={() => p.persona!.onPick(o.value)}
                  >
                    <i />
                    <span>
                      <strong>{o.label}</strong>
                      <small>{own.has(o.value) ? '내가 만든 맞춤' : o.description}</small>
                    </span>
                  </button>
                  {/* a removal is asked about once before it is done */}
                  {own.has(o.value) && custom ? (
                    asking === o.value ? (
                      <span className="ed-opt-ask" role="group" aria-label={o.label + ' 삭제'}>
                        {/* cancel sits where the finger already is: a double touch removes nothing */}
                        <button
                          type="button"
                          className="ed-opt-del"
                          data-testid="ed-persona-remove-yes"
                          disabled={p.persona!.busy}
                          onClick={() => {
                            setAsking(null);
                            setSaid('');
                            void Promise.resolve(custom.onRemove(o.value)).then((r) =>
                              setSaid(personaResultText(r ?? 'ok', custom.max, 'remove'))
                            );
                          }}
                        >
                          삭제
                        </button>
                        <button
                          type="button"
                          data-testid="ed-persona-remove-no"
                          onClick={() => setAsking(null)}
                        >
                          취소
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="ed-opt-more"
                        data-testid="ed-persona-remove"
                        aria-label={o.label + ' 삭제'}
                        onClick={() => setAsking(o.value)}
                      >
                        삭제
                      </button>
                    )
                  ) : null}
                </div>
              ))}
            </div>
            {said ? (
              <p className="ed-sec-note" data-said="" role="alert" data-testid="ed-persona-said">
                {said}
              </p>
            ) : null}
            {custom ? (
              custom.canAdd ? (
                <button
                  type="button"
                  className="ed-opt-add"
                  data-testid="ed-persona-add"
                  disabled={p.persona.busy}
                  onClick={p.onAddPersona}
                >
                  <span>
                    <strong>내 맞춤 만들기</strong>
                    <small>
                      분야마다 관점을 골라 섞습니다 · {custom.left}개 더 만들 수 있습니다
                    </small>
                  </span>
                  <Chevron />
                </button>
              ) : (
                <p className="ed-sec-note" data-testid="ed-persona-full">
                  맞춤은 {custom.max}개까지 만들 수 있습니다. 하나를 지우면 새로 만들 수 있습니다.
                </p>
              )
            ) : null}
          </>
        ) : null}
        <div className="ed-sec">내 기록</div>
        <p className="ed-sec-note">이 기기에서 읽은 것만 셉니다.</p>
        <Week record={p.record} today={p.today} />
        <div className="ed-stats">
          <div>
            <small>지금까지 읽은 글</small>
            <b>
              {p.record.keys.length}
              <em> 편</em>
            </b>
          </div>
          <div>
            <small>읽은 날</small>
            <b>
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
