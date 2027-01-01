import { useCallback, useState } from 'react';

import {
  parseLines,
  withLine,
  withoutLine,
  type SavedLine,
} from '@/features/edition/edition-model';

/*
 * The sentences a reader kept from the briefs (James 2026-12-19: kept sentences are what the
 * reader writes their own report, short video or post from). Kept on the device for now; nothing
 * is stored on the server. A store that cannot be read or written keeps them for the visit.
 */

export const SAVED_LINES_KEY = 'insighta-edition-lines';

function load(): readonly SavedLine[] {
  try {
    return parseLines(JSON.parse(window.localStorage.getItem(SAVED_LINES_KEY) ?? 'null'));
  } catch {
    return [];
  }
}

export interface SavedLinesView {
  lines: readonly SavedLine[];
  keep: (line: SavedLine) => void;
  drop: (id: string) => void;
}

export function useSavedLines(): SavedLinesView {
  const [lines, setLines] = useState<readonly SavedLine[]>(load);
  const change = useCallback((to: (was: readonly SavedLine[]) => readonly SavedLine[]): void => {
    setLines((was) => {
      const next = to(was);
      if (next === was) return was;
      try {
        window.localStorage.setItem(SAVED_LINES_KEY, JSON.stringify(next));
      } catch {
        /* private mode: kept for the visit only */
      }
      return next;
    });
  }, []);
  const keep = useCallback((line: SavedLine) => change((was) => withLine(was, line)), [change]);
  const drop = useCallback((id: string) => change((was) => withoutLine(was, id)), [change]);
  return { lines, keep, drop };
}
