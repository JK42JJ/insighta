import { useEffect, useRef, useState } from 'react';

import {
  deleteBriefUserPersona,
  fetchBriefPersona,
  MorningCardsApiError,
  postBriefUserPersona,
  postUsageEvent,
  putBriefPersona,
  type BriefPersona,
  type BriefPersonaCustomDto,
  type BriefPersonaOption,
} from '@/features/morning-cards/api';
import { WATCH_RETURN_PATH } from '@/shared/lib/watch-path';

/*
 * Brief persona in the account sheet (decision 2026-11-30). Everyone starts on 일반; the setting
 * is shown only when the server offers it (GET /persona offered). A change is stored (PUT
 * /persona), sent as a persona_change usage event and then reloads the watch screen, so every
 * brief kept in memory for the visit is read again from the owner the new persona reads.
 */

/**
 * The words of the setting that are the app's: the title and the note. The personas and their
 * words come from the server (GET /persona options, 2026-12-18); `options` here is what is drawn
 * when the server sends none (a server from before that).
 */
export const BRIEF_PERSONA_COPY = {
  title: '일에 관한 글 맞춤',
  note: '8개 분야 전체에 적용됩니다.',
  options: [
    {
      value: 'general',
      label: '일반',
      // James, 2026-12-01 (in place of the earlier line)
      description: '기본 8개 분야',
    },
    {
      value: 'independent',
      label: '독립해서 일하기',
      description: '가게 운영 · 외주 · 창업 · 강의',
    },
    {
      value: 'company',
      label: '회사에서 일하기',
      description: '취업 준비 · 직장 생활 · 이직',
    },
  ],
  // adding a persona of the reader's own (2026-12-18)
  add: {
    open: '추가',
    title: '내 맞춤 만들기',
    name: '이름',
    namePlaceholder: '예: 내 조합',
    hint: '분야마다 어떤 관점의 글을 읽을지 고르세요.',
    save: '만들기',
    cancel: '취소',
    remove: '삭제',
    mine: '내가 만든 맞춤',
  },
} as const satisfies {
  title: string;
  note: string;
  options: ReadonlyArray<BriefPersonaOption>;
  add: Record<string, string>;
};

/** The options to draw: the server's, or the three built-in ones when it sent none. */
export function briefPersonaOptions(
  fromServer: ReadonlyArray<BriefPersonaOption> | null | undefined
): ReadonlyArray<BriefPersonaOption> {
  return fromServer && fromServer.length > 0 ? fromServer : BRIEF_PERSONA_COPY.options;
}

/** What the account sheet draws: the current persona and how to change it. */
export interface BriefPersonaView {
  value: BriefPersona;
  /** The personas to choose from, in the order they are drawn (briefPersonaOptions). */
  options: ReadonlyArray<BriefPersonaOption>;
  /** A change is on its way: the options do not take another. */
  busy: boolean;
  onPick: (persona: BriefPersona) => void;
  /** Adding a persona of the reader's own; absent when the server does not offer it. */
  custom?: BriefPersonaCustomView;
}

export interface BriefPersonaCustomView {
  /** False at the limit: the add card is not drawn. */
  canAdd: boolean;
  /** How many a reader may add, and how many more this reader can. */
  max: number;
  left: number;
  labelMax: number;
  cells: ReadonlyArray<string>;
  sources: ReadonlyArray<BriefPersonaOption>;
  /** The personas the reader added (value and name). */
  own: ReadonlyArray<{ value: BriefPersona; label: string }>;
  /** Stores a new persona, reads with it and reloads. A failure leaves the sheet as it was and says why. */
  onAdd: (label: string, sources: Record<string, BriefPersona>) => Promise<BriefPersonaResult>;
  /** Removes one of the reader's; when it was the one read with, the watch screen reloads. */
  onRemove: (persona: BriefPersona) => Promise<BriefPersonaResult>;
}

/**
 * How an add or a removal ended, so a screen can say it instead of failing without a word.
 * busy = another change is still being stored; limit = the reader has as many as allowed (409);
 * invalid = the server refused the name or the sources (400); gone = not one of the reader's (404);
 * failed = anything else (network, 5xx).
 */
export type BriefPersonaResult = 'ok' | 'busy' | 'limit' | 'invalid' | 'gone' | 'failed';

const RESULT_OF_STATUS: Readonly<Record<number, BriefPersonaResult>> = {
  400: 'invalid',
  404: 'gone',
  409: 'limit',
};

/** The result a failed request stands for. */
export function briefPersonaFailure(error: unknown): BriefPersonaResult {
  return error instanceof MorningCardsApiError
    ? (RESULT_OF_STATUS[error.statusCode] ?? 'failed')
    : 'failed';
}

/** What is sent for a new persona: the cells that read something other than general. */
export function userPersonaSources(
  picks: Readonly<Record<string, BriefPersona>>
): Record<string, BriefPersona> {
  return Object.fromEntries(Object.entries(picks).filter(([, source]) => source !== 'general'));
}

/** After a change: the watch screen again, with nothing kept from before (as the test clock does). */
const reloadWatch = (): void => window.location.assign(WATCH_RETURN_PATH);

/**
 * The account's brief persona for the account sheet; undefined while asking, when the setting is
 * not offered, or when it could not be read (the sheet then has no such section).
 */
export function useBriefPersona(
  reload: () => void | Promise<void> = reloadWatch
): BriefPersonaView | undefined {
  return useBriefPersonaState(reload).view;
}

/**
 * The same, with whether the first answer is in: a screen that draws the personas in its flow
 * holds their room until then, so nothing moves when they arrive (the edition app, 2026-12-19).
 */
export function useBriefPersonaState(
  /**
   * What reads the briefs again after a change. The default loads the watch screen again. One
   * that answers with a promise keeps the app: when it is done the personas are read again and
   * the setting takes the next change.
   */
  reload: () => void | Promise<void> = reloadWatch
): { view: BriefPersonaView | undefined; settled: boolean } {
  const [settled, setSettled] = useState(false);
  const [value, setValue] = useState<BriefPersona | null>(null);
  const [options, setOptions] = useState<ReadonlyArray<BriefPersonaOption>>(
    BRIEF_PERSONA_COPY.options
  );
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState<BriefPersonaCustomDto | null>(null);
  const busyRef = useRef(false);
  const on = useRef(true);
  const read = (): Promise<void> =>
    fetchBriefPersona()
      .then((d) => {
        if (!on.current || !d.offered) return;
        setOptions(briefPersonaOptions(d.options));
        setCustom(d.custom ?? null);
        setValue(d.persona);
      })
      .catch(() => undefined);
  useEffect(() => {
    on.current = true;
    void read().then(() => on.current && setSettled(true));
    return () => {
      on.current = false;
    };
  }, []);
  if (value === null) return { view: undefined, settled };
  const begin = (): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  };
  const end = (): void => {
    busyRef.current = false;
    setBusy(false);
  };
  /** The briefs are read again; a reload that keeps the app also frees the setting. */
  const again = async (): Promise<void> => {
    const kept = reload();
    if (!kept) return;
    await read();
    await kept.catch(() => undefined);
    if (on.current) end();
  };
  const store = (persona: BriefPersona): Promise<void> =>
    putBriefPersona(persona).then(async (saved) => {
      setValue(saved.persona);
      // never throws; keepalive, so it is not lost to the reload
      await postUsageEvent({ kind: 'persona_change', value: saved.persona });
      await again();
    });
  const view: BriefPersonaView = {
    value,
    options,
    busy,
    onPick: (persona) => {
      if (persona === value || !begin()) return;
      store(persona).catch(end);
    },
    custom: custom
      ? {
          canAdd: custom.own.length < custom.max,
          max: custom.max,
          left: Math.max(0, custom.max - custom.own.length),
          labelMax: custom.label_max,
          cells: custom.cells,
          sources: custom.sources,
          own: custom.own.map((p) => ({ value: p.value, label: p.label })),
          onAdd: (label, sources) => {
            if (!begin()) return Promise.resolve<BriefPersonaResult>('busy');
            return postBriefUserPersona(label, sources)
              .then((added) => store(added.option.value))
              .then((): BriefPersonaResult => 'ok')
              .catch((error: unknown) => {
                end();
                return briefPersonaFailure(error);
              });
          },
          onRemove: (persona) => {
            if (!begin()) return Promise.resolve<BriefPersonaResult>('busy');
            return deleteBriefUserPersona(persona)
              .then((): BriefPersonaResult => {
                if (persona === value) {
                  void again();
                  return 'ok';
                }
                setOptions((all) => all.filter((o) => o.value !== persona));
                setCustom((c) => (c ? { ...c, own: c.own.filter((p) => p.value !== persona) } : c));
                end();
                return 'ok';
              })
              .catch((error: unknown) => {
                end();
                return briefPersonaFailure(error);
              });
          },
        }
      : undefined,
  };
  return { view, settled };
}
