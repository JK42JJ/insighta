import { useEffect, useRef, useState } from 'react';

import {
  fetchBriefPersona,
  postUsageEvent,
  putBriefPersona,
  type BriefPersona,
} from '@/features/morning-cards/api';
import { WATCH_RETURN_PATH } from '@/shared/lib/watch-path';

/*
 * Brief persona in the account sheet (decision 2026-11-30). Everyone starts on 일반; the setting
 * is shown only when the server offers it (GET /persona offered). A change is stored (PUT
 * /persona), sent as a persona_change usage event and then reloads the watch screen, so every
 * brief kept in memory for the visit is read again from the owner the new persona reads.
 */

/**
 * Every word of the setting, in one place (the title and the two persona labels are not final).
 */
export const BRIEF_PERSONA_COPY = {
  title: '일에 관한 글 맞춤',
  note: '비즈니스·학습·인간관계·창작 네 분야의 글이 달라집니다. 나머지 네 분야는 누구에게나 같습니다.',
  options: [
    {
      value: 'general',
      label: '일반',
      description:
        '독립해서 일하든 회사에서 일하든 똑같이 쓸모 있는 글입니다. 처음에는 이 판을 받습니다.',
    },
    {
      value: 'independent',
      label: '독립해서 일하기',
      description: '가게 운영, 외주, 창업, 강의처럼 내 이름으로 일을 꾸리는 데 맞춘 글입니다.',
    },
    {
      value: 'company',
      label: '회사에서 일하기',
      description: '취업 준비, 직장 생활, 이직처럼 회사에 들어가 일하는 데 맞춘 글입니다.',
    },
  ],
} as const satisfies {
  title: string;
  note: string;
  options: ReadonlyArray<{ value: BriefPersona; label: string; description: string }>;
};

/** What the account sheet draws: the current persona and how to change it. */
export interface BriefPersonaView {
  value: BriefPersona;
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
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    let on = true;
    fetchBriefPersona()
      .then((d) => on && d.offered && setValue(d.persona))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, []);
  if (value === null) return undefined;
  return {
    value,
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
