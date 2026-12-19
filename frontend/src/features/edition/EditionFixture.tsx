import { useMemo, useRef, useState } from 'react';

import type { FeedApiCell, MorningHomePages, MorningPage } from '@/features/morning-cards/api';
import { EditionApp, type EditionTab, type EditionWhere } from '@/features/edition/EditionApp';
import fixture from '@/features/edition/edition-fixture.json';
import variants from '@/features/edition/edition-fixture-persona.json';
import { personaArrived } from '@/features/edition/edition-model';
import { clearPlaces } from '@/features/edition/use-read-record';
import { createBriefCache } from '@/features/morning-feed/brief-cache';
import { BRIEF_PERSONA_COPY, type BriefPersonaView } from '@/features/morning-feed/brief-persona';

/*
 * The edition app on stored briefs, without a sign-in (`/morning-cards?fixture=1&view=edition`):
 * what the layout, motion and loading checks run against. `slow` = milliseconds every brief's read
 * takes; `only` = how many fields have a brief; `lengths=1` gives every video a length (the stored
 * briefs lack most of them) so the minutes can be checked; `persona=N` shows the persona setting
 * with N personas of the reader's own already made (kept in memory, limit 3); the company
 * persona reads another stored brief in two fields, so a change of persona can be seen.
 */

interface Fixture {
  today: string;
  cells: FeedApiCell[];
  current: string | null;
  pages: MorningPage[];
}

const DATA = fixture as unknown as Fixture;
/** A made-up length for a video without one: steady per video, between 8 and 23 minutes. */
const lengthOf = (videoId: string): number => {
  let h = 0;
  for (let i = 0; i < videoId.length; i++) h = (h * 31 + videoId.charCodeAt(i)) % 900;
  return 480 + h;
};

const PERSONA_MAX = 3;
/** How long a persona change takes here, so the change can be seen as one (ms). */
const PERSONA_MS = 350;
/** Another persona's briefs of the same day, as stored: the fields where they differ. */
const OTHER = (variants as unknown as Record<string, MorningPage[]>).company ?? [];

export function EditionFixture(p: {
  slow: string | null;
  only: string | null;
  lengths: boolean;
  persona: string | null;
}): JSX.Element {
  const [own, setOwn] = useState<Array<{ value: string; label: string }>>(() =>
    Array.from({ length: Math.min(PERSONA_MAX, Math.max(0, Number(p.persona) || 0)) }, (_, i) => ({
      value: 'u-' + i,
      label: '내 조합 ' + (i + 1),
    }))
  );
  // as the live app does: a change reads the briefs again and draws the app again on the field
  const [view, setView] = useState({
    picked: 'general',
    gen: 0,
    cell: null as string | null,
    tab: 'cover' as EditionTab,
  });
  const [busy, setBusy] = useState(false);
  const where = useRef<EditionWhere>({ cell: null, tab: 'cover' });
  const pick = (to: string): void => {
    if (to === view.picked || busy) return;
    setBusy(true);
    window.setTimeout(() => {
      clearPlaces();
      setBusy(false);
      setView((v) => ({ picked: to, gen: v.gen + 1, ...where.current }));
    }, PERSONA_MS);
  };
  // a fourth persona that the server's settings add, as on stg
  const options = [
    ...BRIEF_PERSONA_COPY.options,
    { value: 'agentic', label: 'AI 개발자', description: '에이전트 개발 · 연구' },
    ...own.map((o) => ({ ...o, description: '' })),
  ];
  const persona: BriefPersonaView | undefined =
    p.persona === null
      ? undefined
      : {
          value: view.picked,
          options,
          busy,
          onPick: pick,
          custom: {
            canAdd: own.length < PERSONA_MAX,
            max: PERSONA_MAX,
            left: PERSONA_MAX - own.length,
            labelMax: 20,
            cells: DATA.cells.filter((c) => c.dom !== -1).map((c) => c.short),
            sources: BRIEF_PERSONA_COPY.options,
            own,
            onAdd: (label) => {
              const value = 'u-' + Date.now();
              setOwn((all) => [...all, { value, label }]);
              pick(value);
              return new Promise((resolve) =>
                window.setTimeout(() => resolve('ok' as const), PERSONA_MS)
              );
            },
            onRemove: (value) => {
              setOwn((all) => all.filter((o) => o.value !== value));
              if (view.picked === value) pick('general');
              return Promise.resolve('ok' as const);
            },
          },
        };
  const slow = Math.max(0, Number(p.slow) || 0);
  const only = Math.max(1, Math.min(DATA.pages.length, Number(p.only) || DATA.pages.length));
  const { home, cache, pages } = useMemo(() => {
    const order = new Map(DATA.cells.map((c, i) => [c.label, i]));
    const pages = [...DATA.pages]
      .sort((a, b) => (order.get(a.domain) ?? 0) - (order.get(b.domain) ?? 0))
      .slice(0, only)
      // the company persona reads another brief in the fields where one was written for it
      .map((pg) => {
        const other = view.picked === 'company' ? OTHER.find((o) => o.domain === pg.domain) : null;
        return other ? { ...other, seen_date: pg.seen_date } : pg;
      })
      .map((pg) =>
        p.lengths
          ? {
              ...pg,
              videos: pg.videos.map((v) => ({
                ...v,
                duration_sec: v.duration_sec ?? lengthOf(v.video_id),
              })),
            }
          : pg
      );
    const current = pages.find((x) => x.domain === DATA.current) ?? pages[0] ?? null;
    const home: MorningHomePages = {
      current,
      lastDomain: current?.domain ?? null,
      others: pages
        .filter((x) => x !== current)
        .map((x) => ({ domain: x.domain, seen_date: x.seen_date, headline: x.headline })),
      today: DATA.today,
      cells: DATA.cells,
      experiment: false,
    };
    const cache = createBriefCache(
      (cell, date) =>
        new Promise((resolve) =>
          window.setTimeout(
            () => resolve(pages.find((x) => x.domain === cell && x.seen_date === date) ?? null),
            slow
          )
        )
    );
    return { home, cache, pages };
  }, [only, slow, p.lengths, view.picked]);
  const label = options.find((o) => o.value === view.picked)?.label ?? '';
  return (
    <EditionApp
      key={view.gen}
      cells={DATA.cells}
      home={home}
      today={DATA.today}
      account={{ name: 'Fixture', email: 'fixture@example.com', onLogout: () => undefined }}
      cache={cache}
      persona={persona}
      startCell={view.cell}
      seed={view.gen > 0 ? pages.filter((x) => x.domain === view.cell) : undefined}
      arrived={view.gen > 0 ? personaArrived(label) : undefined}
      startTab={view.tab}
      onWhere={(w) => {
        where.current = w;
      }}
    />
  );
}
