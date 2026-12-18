import { useState } from 'react';

import { personaRows } from '@/features/edition/edition-model';
import { Chevron } from '@/features/edition/EditionScreens';
import {
  userPersonaSources,
  type BriefPersonaCustomView,
} from '@/features/morning-feed/brief-persona';

/*
 * Making a persona of the reader's own (WO-2026-12-19-edition-usability, the hook of PR #1815): a
 * screen of its own, because eight fields with three views each do not fit a row of the profile.
 * The name comes first (the keyboard's "done" also makes it); each field is one row with its
 * three views side by side, 일반 chosen until another is touched; cancel and make are in the bar
 * at the bottom. A persona made here reads, per field, the brief of the view chosen for it; no new
 * brief is written.
 */

export const PERSONA_FORM_COPY = {
  title: '내 맞춤 만들기',
  lead: '분야마다 어떤 관점의 글을 읽을지 고릅니다. 고르지 않은 분야는 일반으로 읽습니다.',
  name: '이름',
  namePlaceholder: '예: 내 조합',
  save: '만들기',
  saving: '만드는 중',
  cancel: '취소',
} as const;

export function PersonaForm(p: {
  custom: BriefPersonaCustomView;
  /**
   * The app's fields, in its order (cell label and the name the other screens write): the rows
   * follow it. A cell the app does not know keeps its place after them, under its own label.
   */
  fields: ReadonlyArray<{ cell: string; title: string }>;
  /** A change is on its way. */
  busy: boolean;
  onBack: () => void;
}): JSX.Element {
  const copy = PERSONA_FORM_COPY;
  const [name, setName] = useState('');
  const [picks, setPicks] = useState<Record<string, string>>({});
  const label = name.trim();
  const general = p.custom.sources[0]?.value ?? 'general';
  const rows = personaRows(p.custom.cells, p.fields);
  const changed = Object.values(userPersonaSources(picks)).length;
  const send = (): void => {
    if (!label || p.busy) return;
    p.custom.onAdd(label, userPersonaSources(picks));
  };
  return (
    <>
      <div className="ed-progress" />
      <form
        className="ed-scroll"
        data-testid="ed-persona-form"
        aria-label={copy.title}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="ed-pf">
          <h1>{copy.title}</h1>
          <p className="ed-sec-note">{copy.lead}</p>
          <label className="ed-pf-name">
            <span>{copy.name}</span>
            <input
              data-testid="ed-persona-name"
              value={name}
              maxLength={p.custom.labelMax}
              placeholder={copy.namePlaceholder}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="ed-pf-fields">
            {rows.map(({ cell, title }) => (
              <div key={cell} className="ed-pf-field" role="group" aria-label={title}>
                <span className="ed-pf-cell">{title}</span>
                <span className="ed-pf-views">
                  {p.custom.sources.map((src) => {
                    const on = (picks[cell] ?? general) === src.value;
                    return (
                      <button
                        key={src.value}
                        type="button"
                        aria-pressed={on}
                        data-testid={'ed-persona-' + cell + '-' + src.value}
                        onClick={() => setPicks((all) => ({ ...all, [cell]: src.value }))}
                      >
                        {src.label}
                      </button>
                    );
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      </form>
      <div className="ed-bar">
        <button
          type="button"
          className="ed-bar-btn"
          aria-label={copy.cancel}
          data-testid="ed-back"
          onClick={p.onBack}
        >
          <Chevron back />
        </button>
        <span className="ed-pf-count" data-testid="ed-persona-count">
          {changed > 0 ? changed + '개 분야를 바꿨습니다' : '모든 분야 일반'}
        </span>
        <button
          type="button"
          className="ed-pf-save"
          data-testid="ed-persona-save"
          disabled={!label || p.busy}
          onClick={send}
        >
          {p.busy ? copy.saving : copy.save}
        </button>
      </div>
    </>
  );
}
