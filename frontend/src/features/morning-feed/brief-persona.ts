import { useEffect, useRef, useState } from 'react';

import {
  fetchBriefPersona,
  postUsageEvent,
  putBriefPersona,
  type BriefPersona,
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
} as const satisfies {
  title: string;
  note: string;
  options: ReadonlyArray<BriefPersonaOption>;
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
}

/** After a change: the watch screen again, with nothing kept from before (as the test clock does). */
const reloadWatch = (): void => window.location.assign(WATCH_RETURN_PATH);

/**
 * The account's brief persona for the account sheet; undefined while asking, when the setting is
 * not offered, or when it could not be read (the sheet then has no such section).
 */
export function useBriefPersona(reload: () => void = reloadWatch): BriefPersonaView | undefined {
  const [value, setValue] = useState<BriefPersona | null>(null);
  const [options, setOptions] = useState<ReadonlyArray<BriefPersonaOption>>(
    BRIEF_PERSONA_COPY.options
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    let on = true;
    fetchBriefPersona()
      .then((d) => {
        if (!on || !d.offered) return;
        setOptions(briefPersonaOptions(d.options));
        setValue(d.persona);
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, []);
  if (value === null) return undefined;
  return {
    value,
    options,
    busy,
    onPick: (persona) => {
      if (busyRef.current || persona === value) return;
      busyRef.current = true;
      setBusy(true);
      putBriefPersona(persona)
        .then(async (saved) => {
          setValue(saved.persona);
          // never throws; keepalive, so it is not lost to the reload
          await postUsageEvent({ kind: 'persona_change', value: saved.persona });
          reload();
        })
        .catch(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
  };
}
