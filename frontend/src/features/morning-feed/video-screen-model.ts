import type { UsedPart } from '@/features/morning-feed/brief-sentences';

/*
 * The video screen's rows (design v12 영상, 2026-12-05), pure: the parts of a video the brief
 * cites, one row per cited second, and the row the player is at.
 */

export interface VideoRow {
  t: number;
  text: string;
  sentenceId: string;
}

/** One row per cited second (a part's `t` and each of its `more`), ascending by second. */
export function videoRows(parts: UsedPart[]): VideoRow[] {
  return parts
    .flatMap((p) => [p.t, ...p.more].map((t) => ({ t, text: p.text, sentenceId: p.sentenceId })))
    .sort((a, b) => a.t - b.t);
}

/** The row with the latest second not after `sec` (the last of equal seconds); -1 = none. */
export function activeRow(rows: VideoRow[], sec: number): number {
  let hit = -1;
  rows.forEach((r, i) => {
    if (r.t <= sec && (hit < 0 || r.t >= rows[hit]!.t)) hit = i;
  });
  return hit;
}
