/**
 * Headlines a reader saved from the home (design v9 bookmark, James 2026-12-04). The table
 * morning_headline_saves is written only here: a row while saved, none when not.
 */
import {
  FeedValidationError,
  isShownCell,
  kstDayString,
  type FeedDb,
} from '@/modules/morning-feed/feed';
import { isRealDate } from '@/modules/morning-feed/pages';

/** At most this many saved headlines are returned, newest first. */
export const HEADLINE_SAVES_MAX = 500;

export interface HeadlineSave {
  cell: string;
  /** 'YYYY-MM-DD' */
  seen_date: string;
}

/** The reader's saved headlines, newest brief first. */
export async function readHeadlineSaves(db: FeedDb, userId: string): Promise<HeadlineSave[]> {
  const rows = await db.$queryRawUnsafe<Array<{ cell: string; seen_date: string }>>(
    `SELECT cell, to_char(seen_date, 'YYYY-MM-DD') AS seen_date
       FROM public.morning_headline_saves
      WHERE user_id = $1::uuid
      ORDER BY seen_date DESC, created_at DESC
      LIMIT ${HEADLINE_SAVES_MAX}`,
    userId
  );
  return rows.map((r) => ({ cell: r.cell, seen_date: r.seen_date }));
}

/**
 * Saves (on) or unsaves (off) the owner's brief headline (cell, date) for the reader. Saving needs
 * the brief to exist, be shown and not be after today (KST); unsaving needs neither. Idempotent.
 * @throws FeedValidationError on bad input, a future date or a missing brief.
 */
export async function setHeadlineSave(
  db: FeedDb,
  userId: string,
  ownerId: string,
  input: { cell: unknown; date: unknown; on: unknown },
  now: Date = new Date()
): Promise<HeadlineSave & { on: boolean }> {
  if (!userId) throw new FeedValidationError('user_id required');
  if (!isShownCell(input.cell)) throw new FeedValidationError('unknown cell');
  if (!isRealDate(input.date)) throw new FeedValidationError('invalid date');
  if (typeof input.on !== 'boolean') throw new FeedValidationError('invalid on');
  if (!input.on) {
    await db.$executeRawUnsafe(
      `DELETE FROM public.morning_headline_saves
        WHERE user_id = $1::uuid AND cell = $2 AND seen_date = $3::date`,
      userId,
      input.cell,
      input.date
    );
    return { cell: input.cell, seen_date: input.date, on: false };
  }
  if (input.date > kstDayString(now)) throw new FeedValidationError('brief is in the future');
  const exists = await db.$queryRawUnsafe<Array<{ one: number }>>(
    `SELECT 1 AS one FROM public.morning_pages
      WHERE user_id = $1::uuid AND cell = $2 AND seen_date = $3::date
        AND hidden_at IS NULL`,
    ownerId,
    input.cell,
    input.date
  );
  if (exists.length === 0) throw new FeedValidationError('brief not found');
  await db.$executeRawUnsafe(
    `INSERT INTO public.morning_headline_saves (user_id, cell, seen_date)
     VALUES ($1::uuid, $2, $3::date)
     ON CONFLICT (user_id, cell, seen_date) DO NOTHING`,
    userId,
    input.cell,
    input.date
  );
  return { cell: input.cell, seen_date: input.date, on: true };
}
