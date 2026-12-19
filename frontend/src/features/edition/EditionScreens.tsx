import { useState, type CSSProperties, type ReactNode } from 'react';

import {
  briefKey,
  fullDays,
  LINE_SPANS,
  linesIn,
  minutesLabel,
  personaResultText,
  shortDate,
  tintOf,
  weekOf,
  type EditionField,
  type LineSpan,
  type ReadRecord,
  type SavedLine,
} from '@/features/edition/edition-model';
import type { BriefPersonaView } from '@/features/morning-feed/brief-persona';
import { thumbUrl } from '@/features/morning-feed/thumb-load';
import { BrandLogo } from '@/shared/ui/brand-logo/BrandLogo';
import { PersonaFace } from '@/features/edition/PersonaFace';

/*
 * The edition app's screens other than the brief (WO-2026-12-18-edition-app; laid out again from
 * the reader scenarios of WO-2026-12-19-edition-usability): what stands above and under a field's
 * page, the index, the edition's end, the saved headlines and the profile. They only draw what
 * they are given.
 */

/** Sizes a persona's face is drawn at (px): the row at a page's top, a chip, the bar, a list. */
const FACE_ROW_PX = 44;
const FACE_CHIP_PX = 28;
const FACE_BAR_PX = 26;
const FACE_LIST_PX = 44;
/** The logo's word at the top of a page (px). */
const BRAND_WORD_PX = 18;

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

/** What the screens say about the personas: people a reader reads as. */
export const PEOPLE_COPY = {
  group: '누구의 눈으로 읽을지',
  sheetTitle: '누구의 눈으로 읽을까요',
  sheetNote: '같은 날의 8개 분야를 그 사람에게 맞춘 글로 읽습니다.',
  add: '직접 만들기',
  addNote: '분야마다 누구의 글을 읽을지 골라 섞습니다',
  mine: '내가 만든 사람',
  others: '이 분야를 다른 사람의 눈으로 읽기',
  nextSmall: '다음 사람 · 같은 날의 8개 분야',
  nextLead: '의 눈으로 이어 읽기',
} as const;

/** The personas as people in a row: one touch reads today's briefs as another one. */
export function ViewChips(p: {
  persona: BriefPersonaView | undefined;
  onAdd: () => void;
  /** What the buttons' test ids start with. */
  id: string;
}): JSX.Element | null {
  if (!p.persona) return null;
  return (
    <div className="ed-views" role="group" aria-label={PEOPLE_COPY.group}>
      {p.persona.options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="ed-view"
          aria-pressed={p.persona!.value === o.value}
          disabled={p.persona!.busy}
          data-testid={p.id + o.value}
          onClick={() => p.persona!.onPick(o.value)}
        >
          <PersonaFace id={o.value} label={o.label} size={FACE_ROW_PX} />
          <span>{o.label}</span>
        </button>
      ))}
      {p.persona.custom?.canAdd ? (
        <button
          type="button"
          className="ed-view"
          data-add=""
          aria-label={PEOPLE_COPY.add}
          disabled={p.persona.busy}
          data-testid={p.id + 'add'}
          onClick={p.onAdd}
        >
          <i aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 14 14">
              <path d="M7 2v10M2 7h10" />
            </svg>
          </i>
          <span>{PEOPLE_COPY.add}</span>
        </button>
      ) : null}
    </div>
  );
}

/** The app's line and the personas, at the top of every field's page. */
export function PageTop(p: {
  today: string;
  persona: BriefPersonaView | undefined;
  /** The personas are still being asked for: the row's room is held. */
  wait?: boolean;
  /** A dark ground: the logo is drawn for it. */
  dark?: boolean;
  onAddPersona: () => void;
}): JSX.Element {
  return (
    <div className="ed-top">
      <div className="ed-top-line">
        <BrandLogo dark={p.dark} word={BRAND_WORD_PX} />
        <span className="ed-head-meta">{shortDate(p.today)}</span>
      </div>
      {!p.persona && p.wait ? (
        <div className="ed-views" data-wait="" aria-hidden="true" data-testid="ed-views-wait" />
      ) : (
        <ViewChips persona={p.persona} onAdd={p.onAddPersona} id="ed-view-" />
      )}
    </div>
  );
}

/** After a text: the same field as the other personas read it, one touch each. */
export function OtherViews(p: { persona: BriefPersonaView | undefined }): JSX.Element | null {
  const others = p.persona?.options.filter((o) => o.value !== p.persona!.value) ?? [];
  if (!p.persona || others.length === 0) return null;
  return (
    <div className="ed-others" data-testid="ed-others">
      <span>{PEOPLE_COPY.others}</span>
      <div>
        {others.map((o) => (
          <button
            key={o.value}
            type="button"
            className="ed-person"
            disabled={p.persona!.busy}
            data-testid={'ed-other-' + o.value}
            onClick={() => p.persona!.onPick(o.value)}
          >
            <PersonaFace id={o.value} label={o.label} size={FACE_CHIP_PX} />
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A persona as the bars and blocks name it. */
export interface PersonOption {
  value: string;
  label: string;
  description?: string;
}

/**
 * Under the fields: who is being read as, save and share for the field on screen, where the
 * reader is among the fields, and what follows: the next field by name (the same sideways move
 * the finger makes) or, after the last field, the next person, drawn as a person so that it is
 * not taken for one more field.
 */
export function ReadBar(p: {
  states: FieldState[];
  saved: boolean;
  next: EditionField | null;
  /** After the last field: the persona whose briefs follow; null = none, the day ends. */
  nextView: PersonOption | null;
  /** The persona being read; null = the setting is not offered. */
  view: PersonOption | null;
  onViews: () => void;
  onSave: () => void;
  onShare: () => void;
  onNext: () => void;
}): JSX.Element {
  const toPerson = !p.next && p.nextView;
  return (
    <div className="ed-bar ed-readbar" data-testid="ed-bar">
      {p.view ? (
        <button
          type="button"
          className="ed-bar-view"
          aria-label={'읽는 사람 바꾸기, 지금 ' + p.view.label}
          aria-haspopup="dialog"
          data-testid="ed-bar-view"
          onClick={p.onViews}
        >
          <PersonaFace id={p.view.value} label={p.view.label} size={FACE_BAR_PX} />
          <span>{p.view.label}</span>
          <svg width="10" height="7" viewBox="0 0 10 7" aria-hidden="true">
            <path d="M1 1.5l4 4 4-4" />
          </svg>
        </button>
      ) : null}
      <button
        type="button"
        className="ed-bar-btn"
        aria-label={p.saved ? '저장 취소' : '헤드라인 저장'}
        aria-pressed={p.saved}
        data-testid="ed-save"
        onClick={p.onSave}
      >
        <SaveIcon />
      </button>
      <button
        type="button"
        className="ed-bar-btn"
        aria-label="카카오톡으로 보내기"
        data-testid="ed-share"
        onClick={p.onShare}
      >
        <ShareIcon />
      </button>
      <Segments states={p.states} />
      <button
        type="button"
        className="ed-bar-next"
        data-person={toPerson ? '' : undefined}
        data-testid="ed-next"
        onClick={p.onNext}
      >
        {p.next ? (
          <span>
            <b className="ed-num">{p.next.no}</b> {p.next.title}
          </span>
        ) : toPerson ? (
          <>
            <PersonaFace id={toPerson.value} label={toPerson.label} size={FACE_BAR_PX} />
            <span>{toPerson.label}</span>
          </>
        ) : (
          <span>오늘은 여기까지</span>
        )}
        <Chevron />
      </button>
    </div>
  );
}

/** The personas in a sheet from the lower edge: one touch reads today's briefs as another one. */
export function ViewSheet(p: {
  persona: BriefPersonaView;
  /** Leaving: drawn on its way down. */
  off: boolean;
  onPick: (value: string) => void;
  onAdd: () => void;
  onClose: () => void;
}): JSX.Element {
  const own = new Set((p.persona.custom?.own ?? []).map((o) => o.value));
  return (
    <div className="ed-sheet" data-off={p.off ? '' : undefined} data-testid="ed-sheet">
      <button type="button" className="ed-sheet-dim" aria-label="닫기" onClick={p.onClose} />
      <div className="ed-sheet-in" role="dialog" aria-label={PEOPLE_COPY.sheetTitle}>
        <h2>{PEOPLE_COPY.sheetTitle}</h2>
        <p className="ed-sec-note">{PEOPLE_COPY.sheetNote}</p>
        <div className="ed-opts">
          {p.persona.options.map((o) => (
            <div key={o.value} className="ed-opt-row">
              <button
                type="button"
                className="ed-opt"
                data-face=""
                aria-pressed={p.persona.value === o.value}
                data-testid={'ed-sheet-' + o.value}
                onClick={() => p.onPick(o.value)}
              >
                <PersonaFace id={o.value} label={o.label} size={FACE_LIST_PX} />
                <span>
                  <strong>{o.label}</strong>
                  <small>{own.has(o.value) ? PEOPLE_COPY.mine : o.description}</small>
                </span>
              </button>
            </div>
          ))}
        </div>
        {p.persona.custom?.canAdd ? (
          <button type="button" className="ed-opt-add" data-testid="ed-sheet-add" onClick={p.onAdd}>
            <span>
              <strong>{PEOPLE_COPY.add}</strong>
              <small>{PEOPLE_COPY.addNote}</small>
            </span>
            <Chevron />
          </button>
        ) : null}
      </div>
    </div>
  );
}

const NAV_ICONS: Readonly<Record<string, string>> = {
  cover: 'M4 5.5h14M4 11h14M4 16.5h8',
  index: 'M4.5 5.5h.01M8.5 5.5H18M4.5 11h.01M8.5 11H18M4.5 16.5h.01M8.5 16.5H18',
  saved: ICON_SAVE,
  me: 'M11 11a3.6 3.6 0 100-7.2 3.6 3.6 0 000 7.2zM4.2 18.6c.8-3 3.5-4.8 6.8-4.8s6 1.8 6.8 4.8',
};
export function NavIcon(p: { tab: string }): JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d={NAV_ICONS[p.tab] ?? ''} />
    </svg>
  );
}

export function IndexScreen(p: {
  fields: EditionField[];
  states: FieldState[];
  today: string;
  readCount: number;
  openCount: number;
  /** The personas: the index lists the edition of the one chosen here. */
  persona: BriefPersonaView | undefined;
  /** Per field (cell), the first video of its brief: its still stands beside the headline. */
  stills: Readonly<Record<string, string>>;
  onAddPersona: () => void;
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
      {p.persona ? (
        <div className="ed-top" data-busy={p.persona.busy ? '' : undefined}>
          <ViewChips persona={p.persona} onAdd={p.onAddPersona} id="ed-index-view-" />
        </div>
      ) : null}
      <div className="ed-scroll" data-busy={p.persona?.busy ? '' : undefined}>
        <div className="ed-list" data-testid="ed-index">
          {p.fields.map((f, i) => {
            const s = p.states[i]!;
            return (
              <button
                key={f.cell}
                type="button"
                className="ed-item"
                data-s={s}
                data-pic={p.stills[f.cell] ? '' : undefined}
                style={tintOf(f.no)}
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
                {p.stills[f.cell] ? (
                  <i className="ed-item-pic" aria-hidden="true">
                    <img
                      src={thumbUrl(p.stills[f.cell]!, 'mqdefault')}
                      alt=""
                      width={320}
                      height={180}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                    />
                  </i>
                ) : null}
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
            {shortDate(p.today)} ·{' '}
            {done ? '오늘 브리프를 다 읽었습니다' : '오늘 브리프를 읽고 있습니다'}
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
              오늘 브리프는{' '}
              <b>
                영상 {p.totals.videos}편
                {p.totals.seconds !== null ? ' · ' + minutesLabel(p.totals.seconds) : ''}
              </b>
              을 <b>{p.totals.readMin}분</b>에 읽을 수 있게 정리한 글입니다.
            </p>
          ) : null}
          <Week record={p.record} today={p.today} />
          <div className="ed-end-foot">
            {done ? <p className="ed-end-next">내일 새 브리프가 나옵니다.</p> : null}
            <button type="button" className="ed-end-again" onClick={p.onIndex}>
              오늘 브리프 목차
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
  /** The sentences kept, newest first, and today's day for the spans. */
  lines: readonly SavedLine[];
  today: string;
  onOpen: (row: SavedRow) => void;
  onSave: (row: SavedRow, to: boolean) => void;
  onOpenLine: (line: SavedLine) => void;
  onDropLine: (line: SavedLine) => void;
  /** The shown sentences as text, to write from. */
  onCopyLines: (lines: SavedLine[]) => void;
}): JSX.Element {
  const n = p.rows.filter((r) => r.saved).length;
  const [kind, setKind] = useState<'lines' | 'heads'>('lines');
  const [span, setSpan] = useState<LineSpan>('all');
  const shown = linesIn(p.lines, p.today, span);
  return (
    <>
      <div className="ed-head">
        <h1>저장</h1>
      </div>
      <div className="ed-top">
        <div className="ed-kinds" role="tablist" aria-label="저장한 것">
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'lines'}
            data-testid="ed-saved-lines-tab"
            onClick={() => setKind('lines')}
          >
            문장 <b>{p.lines.length}</b>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'heads'}
            data-testid="ed-saved-heads-tab"
            onClick={() => setKind('heads')}
          >
            헤드라인 <b>{p.loading ? '' : n}</b>
          </button>
        </div>
      </div>
      <div className="ed-scroll" hidden={kind !== 'lines'}>
        <div className="ed-list" data-testid="ed-lines">
          {p.lines.length === 0 ? (
            <p className="ed-empty">
              글을 읽다가 문장을 누르면 저장할 수 있습니다. 모은 문장은 내 글이나 영상, 보고서를 쓸
              때 그대로 꺼내 쓸 수 있습니다.
            </p>
          ) : (
            <>
              <div className="ed-spans" role="group" aria-label="기간">
                {LINE_SPANS.map((sp) => (
                  <button
                    key={sp.value}
                    type="button"
                    className="ed-view"
                    aria-pressed={span === sp.value}
                    data-testid={'ed-span-' + sp.value}
                    onClick={() => setSpan(sp.value)}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
              {shown.length === 0 ? (
                <p className="ed-empty">이 기간에 저장한 문장이 없습니다.</p>
              ) : null}
              {shown.map((l) => (
                <div key={l.id} className="ed-item" data-testid="ed-line">
                  <button
                    type="button"
                    className="ed-mark"
                    aria-label="문장 저장 취소"
                    aria-pressed="true"
                    onClick={() => p.onDropLine(l)}
                  >
                    <SaveIcon />
                  </button>
                  <button type="button" onClick={() => p.onOpenLine(l)}>
                    <span className="ed-line-text">{l.text}</span>
                    <span className="ed-item-top">
                      <span className="ed-item-name">{l.title}</span>
                      <span className="ed-item-meta">{shortDate(l.date)}</span>
                    </span>
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {/* under the list, where a thumb reaches: the shown sentences as text */}
      {kind === 'lines' && shown.length > 0 ? (
        <button
          type="button"
          className="ed-copy"
          data-testid="ed-lines-copy"
          onClick={() => p.onCopyLines(shown)}
        >
          <span>
            <strong>문장 {shown.length}개 복사</strong>
            <small>헤드라인과 영상 주소가 함께 복사됩니다</small>
          </span>
          <Chevron />
        </button>
      ) : null}
      <div className="ed-scroll" hidden={kind !== 'heads'}>
        <div className="ed-list" data-testid="ed-saved">
          {!p.loading && p.rows.length === 0 ? (
            <p className="ed-empty">
              글 아래의 책갈피를 누르면 그 글의 헤드라인이 여기에 모입니다.
            </p>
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
            <div className="ed-sec">{PEOPLE_COPY.sheetTitle}</div>
            <p className="ed-sec-note">{PEOPLE_COPY.sheetNote}</p>
            <div className="ed-opts" data-testid="ed-personas">
              {/* the server's list: the three shared ones, then the reader's own */}
              {p.persona.options.map((o) => (
                <div key={o.value} className="ed-opt-row">
                  <button
                    type="button"
                    className="ed-opt"
                    data-face=""
                    aria-pressed={p.persona!.value === o.value}
                    disabled={p.persona!.busy}
                    onClick={() => p.persona!.onPick(o.value)}
                  >
                    <PersonaFace id={o.value} label={o.label} size={FACE_LIST_PX} />
                    <span>
                      <strong>{o.label}</strong>
                      <small>{own.has(o.value) ? PEOPLE_COPY.mine : o.description}</small>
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
                    <strong>{PEOPLE_COPY.add}</strong>
                    <small>
                      {PEOPLE_COPY.addNote} · {custom.left}명 더 만들 수 있습니다
                    </small>
                  </span>
                  <Chevron />
                </button>
              ) : (
                <p className="ed-sec-note" data-testid="ed-persona-full">
                  직접 만든 사람은 {custom.max}명까지 둘 수 있습니다. 한 명을 지우면 새로 만들 수
                  있습니다.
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
