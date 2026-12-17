/**
 * Brief persona (decision 2026-11-30; any configured persona and all eight cells since
 * 2026-12-18): a reader may read the persona cells' briefs
 * (BRIEF_PERSONA_CELLS) from a persona owner's pages (MORNING_BRIEF_PERSONA_OWNERS) instead of the
 * shared owner's. No row in morning_brief_persona = general. The table is written only here.
 *
 * Whose page a reader sees is decided per brief (cell + date): the persona owner's when it has a
 * visible page there, else the general owner's. So one brief is never a mix of two owners, and an
 * event or a reaction names the owner of the brief that was on screen.
 */
import {
  BRIEF_PERSONA_CELLS,
  BRIEF_PERSONA_GENERAL,
  briefOwnerFor,
  getMorningCardsConfig,
  isBriefPersona,
  isBriefPersonaCell,
  isBriefPersonaOffered,
  type BriefPersona,
} from '@/config/morning-cards';
import { FeedValidationError, kstDayString, type FeedDb } from '@/modules/morning-feed/feed';

/**
 * The viewer's stored persona; 'general' when there is no row or the stored id is not in the
 * current list (briefPersonaOptions: a persona taken out of the configuration).
 */
export async function readBriefPersona(
  db: FeedDb,
  userId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<BriefPersona> {
  if (!userId) throw new FeedValidationError('user_id required');
  const rows = await db.$queryRawUnsafe<Array<{ persona: string }>>(
    `SELECT persona FROM public.morning_brief_persona WHERE user_id = $1::uuid`,
    userId
  );
  const p = rows[0]?.persona;
  return isBriefPersona(p, env) ? p : BRIEF_PERSONA_GENERAL;
}

/** Stores the viewer's choice: 'general' removes the row, the others upsert it (source 'self'). */
export async function saveBriefPersona(
  db: FeedDb,
  userId: string,
  persona: BriefPersona
): Promise<void> {
  if (!userId) throw new FeedValidationError('user_id required');
  if (persona === BRIEF_PERSONA_GENERAL) {
    await db.$executeRawUnsafe(
      `DELETE FROM public.morning_brief_persona WHERE user_id = $1::uuid`,
      userId
    );
    return;
  }
  await db.$executeRawUnsafe(
    `INSERT INTO public.morning_brief_persona (user_id, persona, source, updated_at)
     VALUES ($1::uuid, $2, 'self', now())
     ON CONFLICT (user_id)
     DO UPDATE SET persona = EXCLUDED.persona, source = 'self', updated_at = now()`,
    userId,
    persona
  );
}

/** True when `ownerId` has a page for (cell, date) that a reader may see at `now` (same rule as readPage). */
async function hasVisiblePage(
  db: FeedDb,
  ownerId: string,
  cell: string,
  date: string,
  now: Date
): Promise<boolean> {
  const rows = await db.$queryRawUnsafe<Array<{ one: number }>>(
    `SELECT 1 AS one FROM public.morning_pages p
      WHERE p.user_id = $1::uuid AND p.cell = $2 AND p.seen_date = $3::date
        AND p.seen_date <= $4::date AND p.hidden_at IS NULL`,
    ownerId,
    cell,
    date,
    kstDayString(now)
  );
  return rows.length > 0;
}

/** The persona owner of the home: its account and the cells it can stand in for. */
export interface PersonaOwner {
  ownerId: string;
  cells: readonly string[];
}

/** Whose pages one viewer reads, for one request. The persona is read at most once. */
export interface BriefOwnerResolver {
  /** The shared owner (briefOwnerFor): every non-persona brief, and the fallback. */
  readonly general: string;
  /** The persona owner for this viewer, or null: not offered, general, none configured. */
  personaOwner: () => Promise<PersonaOwner | null>;
  /** The persona owner that may stand in for `cell`, or null (not a persona cell, or as above). */
  candidateFor: (cell: string) => Promise<string | null>;
  /**
   * The owner of the brief (cell, date) as it is shown: the persona owner when it has a visible
   * page there, else the general owner. `now` may be given lazily (only read when needed).
   */
  ownerFor: (cell: string, date: string, now: Date | (() => Promise<Date>)) => Promise<string>;
}

export function createBriefOwnerResolver(
  db: FeedDb,
  viewerId: string,
  env: NodeJS.ProcessEnv = process.env
): BriefOwnerResolver {
  const general = briefOwnerFor(viewerId, env);
  let persona: Promise<PersonaOwner | null> | null = null;

  const personaOwner = (): Promise<PersonaOwner | null> => {
    if (persona) return persona;
    const owners = getMorningCardsConfig(env).personaOwners;
    // nothing configured, or not offered to this viewer: no read at all
    if (Object.keys(owners).length === 0 || !isBriefPersonaOffered(viewerId, env)) {
      persona = Promise.resolve(null);
      return persona;
    }
    persona = readBriefPersona(db, viewerId, env).then((p) => {
      if (p === BRIEF_PERSONA_GENERAL) return null;
      const ownerId = owners[p];
      return ownerId && ownerId !== general ? { ownerId, cells: BRIEF_PERSONA_CELLS } : null;
    });
    return persona;
  };

  const candidateFor = async (cell: string): Promise<string | null> => {
    if (!isBriefPersonaCell(cell)) return null;
    return (await personaOwner())?.ownerId ?? null;
  };

  const ownerFor = async (
    cell: string,
    date: string,
    now: Date | (() => Promise<Date>)
  ): Promise<string> => {
    const candidate = await candidateFor(cell);
    if (!candidate) return general;
    const at = typeof now === 'function' ? await now() : now;
    return (await hasVisiblePage(db, candidate, cell, date, at)) ? candidate : general;
  };

  return { general, personaOwner, candidateFor, ownerFor };
}
