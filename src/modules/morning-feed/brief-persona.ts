/**
 * Brief persona (decision 2026-11-30; any configured persona and all eight cells since
 * 2026-12-18): a reader may read the persona cells' briefs
 * (BRIEF_PERSONA_CELLS) from a persona owner's pages (MORNING_BRIEF_PERSONA_OWNERS) instead of the
 * shared owner's. No row in morning_brief_persona = general. The table is written only here.
 * A reader may also add personas of their own (morning_brief_user_personas, 2026-12-18): each
 * names, per goal cell, the base persona whose brief is read there.
 *
 * Whose page a reader sees is decided per brief (cell + date): the persona owner's when it has a
 * visible page there, else the general owner's. So one brief is never a mix of two owners, and an
 * event or a reaction names the owner of the brief that was on screen.
 */
import { randomBytes } from 'node:crypto';

import {
  BRIEF_PERSONA_CELLS,
  BRIEF_PERSONA_GENERAL,
  BRIEF_PERSONA_LABEL_MAX,
  BRIEF_USER_PERSONA_MAX,
  BRIEF_USER_PERSONA_SLUG_HEX_BYTES,
  BRIEF_USER_PERSONA_SLUG_PATTERN,
  briefOwnerFor,
  briefPersonaOptions,
  getMorningCardsConfig,
  isBriefPersona,
  isBriefPersonaCell,
  isBriefPersonaOffered,
  type BriefPersona,
  type BriefPersonaOption,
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
  if (isBriefPersona(p, env)) return p;
  // a persona the reader added (morning_brief_user_personas); a removed one reads as general
  if (typeof p === 'string' && BRIEF_USER_PERSONA_SLUG_PATTERN.test(p)) {
    return (await readUserPersona(db, userId, p)) ? p : BRIEF_PERSONA_GENERAL;
  }
  return BRIEF_PERSONA_GENERAL;
}

/** A persona a reader added: per goal cell, the base persona whose brief it reads there. */
export interface UserPersona {
  value: BriefPersona;
  label: string;
  /** Goal cell label -> base persona id (never 'general': such a cell is left out). */
  sources: Readonly<Record<string, string>>;
}

export class UserPersonaLimitError extends Error {
  constructor() {
    super('user persona limit reached');
    this.name = 'UserPersonaLimitError';
  }
}

interface UserPersonaRow {
  slug: string;
  label: string;
  sources: unknown;
}

/** Keeps only what can be read now: a known goal cell and a base persona of the current list. */
function cleanSources(raw: unknown, env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [cell, source] of Object.entries(raw as Record<string, unknown>)) {
    if (!BRIEF_PERSONA_CELLS.includes(cell)) continue;
    if (source === BRIEF_PERSONA_GENERAL || !isBriefPersona(source, env)) continue;
    out[cell] = source;
  }
  return out;
}

const rowToUserPersona = (r: UserPersonaRow, env: NodeJS.ProcessEnv): UserPersona => ({
  value: r.slug,
  label: r.label,
  sources: cleanSources(r.sources, env),
});

/** The personas `userId` added, oldest first. */
export async function listUserPersonas(
  db: FeedDb,
  userId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<UserPersona[]> {
  if (!userId) throw new FeedValidationError('user_id required');
  const rows = await db.$queryRawUnsafe<UserPersonaRow[]>(
    `SELECT slug, label, sources FROM public.morning_brief_user_personas
      WHERE user_id = $1::uuid ORDER BY created_at, slug`,
    userId
  );
  return rows.map((r) => rowToUserPersona(r, env));
}

async function readUserPersona(
  db: FeedDb,
  userId: string,
  slug: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<UserPersona | null> {
  const rows = await db.$queryRawUnsafe<UserPersonaRow[]>(
    `SELECT slug, label, sources FROM public.morning_brief_user_personas
      WHERE user_id = $1::uuid AND slug = $2`,
    userId,
    slug
  );
  return rows[0] ? rowToUserPersona(rows[0], env) : null;
}

/**
 * The words an added persona is drawn with: the base personas it reads from, in list order
 * (e.g. "독립해서 일하기 · 회사에서 일하기"); the general words when every cell is general.
 */
export function userPersonaOption(
  p: UserPersona,
  env: NodeJS.ProcessEnv = process.env
): BriefPersonaOption {
  const base = briefPersonaOptions(env);
  const used = new Set(Object.values(p.sources));
  const names = base.filter((o) => used.has(o.value)).map((o) => o.label);
  const general = base.find((o) => o.value === BRIEF_PERSONA_GENERAL);
  return {
    value: p.value,
    label: p.label,
    description: names.length > 0 ? names.join(' · ') : (general?.description ?? ''),
  };
}

/**
 * Adds a persona for `userId`. `label`: 1..BRIEF_PERSONA_LABEL_MAX characters after trimming.
 * `sources`: an object of goal cell -> base persona id; an unknown cell or id is a validation
 * error, 'general' is accepted and not stored. Throws UserPersonaLimitError at the limit.
 */
export async function addUserPersona(
  db: FeedDb,
  userId: string,
  input: { label?: unknown; sources?: unknown },
  env: NodeJS.ProcessEnv = process.env
): Promise<UserPersona> {
  if (!userId) throw new FeedValidationError('user_id required');
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (label.length < 1 || [...label].length > BRIEF_PERSONA_LABEL_MAX) {
    throw new FeedValidationError('invalid_label');
  }
  const raw = input.sources ?? {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new FeedValidationError('invalid_sources');
  }
  for (const [cell, source] of Object.entries(raw as Record<string, unknown>)) {
    if (!BRIEF_PERSONA_CELLS.includes(cell) || !isBriefPersona(source, env)) {
      throw new FeedValidationError('invalid_sources');
    }
  }
  const sources = cleanSources(raw, env);
  const count = await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM public.morning_brief_user_personas WHERE user_id = $1::uuid`,
    userId
  );
  if ((count[0]?.n ?? 0) >= BRIEF_USER_PERSONA_MAX) throw new UserPersonaLimitError();
  const slug = 'u-' + randomBytes(BRIEF_USER_PERSONA_SLUG_HEX_BYTES).toString('hex');
  await db.$executeRawUnsafe(
    `INSERT INTO public.morning_brief_user_personas (user_id, slug, label, sources)
     VALUES ($1::uuid, $2, $3, $4::jsonb)`,
    userId,
    slug,
    label,
    JSON.stringify(sources)
  );
  return { value: slug, label, sources };
}

/**
 * Removes a persona `userId` added; true when a row was removed. When it was the one the reader
 * reads with, the choice is removed too (general again).
 */
export async function removeUserPersona(
  db: FeedDb,
  userId: string,
  slug: string
): Promise<boolean> {
  if (!userId) throw new FeedValidationError('user_id required');
  if (!BRIEF_USER_PERSONA_SLUG_PATTERN.test(slug)) return false;
  const n = await db.$executeRawUnsafe(
    `DELETE FROM public.morning_brief_user_personas WHERE user_id = $1::uuid AND slug = $2`,
    userId,
    slug
  );
  await db.$executeRawUnsafe(
    `DELETE FROM public.morning_brief_persona WHERE user_id = $1::uuid AND persona = $2`,
    userId,
    slug
  );
  return Number(n) > 0;
}

/** True when `persona` can be stored for `userId`: one of the list, or one the reader added. */
export async function isPersonaOf(
  db: FeedDb,
  userId: string,
  persona: unknown,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  if (isBriefPersona(persona, env)) return true;
  if (typeof persona !== 'string' || !BRIEF_USER_PERSONA_SLUG_PATTERN.test(persona)) return false;
  return (await readUserPersona(db, userId, persona, env)) !== null;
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

/** A persona owner of the home: its account and the cells it can stand in for. */
export interface PersonaOwner {
  ownerId: string;
  cells: readonly string[];
}

/** Whose pages one viewer reads, for one request. The persona is read at most once. */
export interface BriefOwnerResolver {
  /** The shared owner (briefOwnerFor): every non-persona brief, and the fallback. */
  readonly general: string;
  /**
   * The persona owners for this viewer, each with its cells (no cell twice); empty: not offered,
   * general, none configured. A configured persona has one owner for every cell; a persona the
   * reader added has one per base persona it reads from.
   */
  personaOwners: () => Promise<PersonaOwner[]>;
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
  let persona: Promise<PersonaOwner[]> | null = null;

  const personaOwners = (): Promise<PersonaOwner[]> => {
    if (persona) return persona;
    const owners = getMorningCardsConfig(env).personaOwners;
    // nothing configured, or not offered to this viewer: no read at all
    if (Object.keys(owners).length === 0 || !isBriefPersonaOffered(viewerId, env)) {
      persona = Promise.resolve([]);
      return persona;
    }
    persona = readBriefPersona(db, viewerId, env).then(async (p) => {
      if (p === BRIEF_PERSONA_GENERAL) return [];
      if (!BRIEF_USER_PERSONA_SLUG_PATTERN.test(p) || isBriefPersona(p, env)) {
        const ownerId = owners[p];
        return ownerId && ownerId !== general ? [{ ownerId, cells: BRIEF_PERSONA_CELLS }] : [];
      }
      // a persona the reader added: its cells grouped by the owner of the base persona read there
      const own = await readUserPersona(db, viewerId, p, env);
      const byOwner = new Map<string, string[]>();
      for (const [cell, source] of Object.entries(own?.sources ?? {})) {
        const ownerId = owners[source];
        if (!ownerId || ownerId === general) continue;
        byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), cell]);
      }
      return [...byOwner].map(([ownerId, cells]) => ({ ownerId, cells }));
    });
    return persona;
  };

  const candidateFor = async (cell: string): Promise<string | null> => {
    if (!isBriefPersonaCell(cell)) return null;
    return (await personaOwners()).find((o) => o.cells.includes(cell))?.ownerId ?? null;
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

  return { general, personaOwners, candidateFor, ownerFor };
}
