import { useMemo } from 'react';

import type { FeedApiCell, MorningHomePages, MorningPage } from '@/features/morning-cards/api';
import { EditionApp } from '@/features/edition/EditionApp';
import fixture from '@/features/edition/edition-fixture.json';
import { createBriefCache } from '@/features/morning-feed/brief-cache';

/*
 * The edition app on stored briefs, without a sign-in (`/morning-cards?fixture=1&view=edition`):
 * what the layout, motion and loading checks run against. `slow` = milliseconds every brief's read
 * takes; `only` = how many fields have a brief; `lengths=1` gives every video a length (the stored
 * briefs lack most of them) so the bars and the minutes can be checked.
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

export function EditionFixture(p: {
  slow: string | null;
  only: string | null;
  lengths: boolean;
}): JSX.Element {
  const slow = Math.max(0, Number(p.slow) || 0);
  const only = Math.max(1, Math.min(DATA.pages.length, Number(p.only) || DATA.pages.length));
  const { home, cache } = useMemo(() => {
    const order = new Map(DATA.cells.map((c, i) => [c.label, i]));
    const pages = [...DATA.pages]
      .sort((a, b) => (order.get(a.domain) ?? 0) - (order.get(b.domain) ?? 0))
      .slice(0, only)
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
    return { home, cache };
  }, [only, slow, p.lengths]);
  return (
    <EditionApp
      cells={DATA.cells}
      home={home}
      today={DATA.today}
      account={{ name: 'Fixture', email: 'fixture@example.com', onLogout: () => undefined }}
      cache={cache}
    />
  );
}
