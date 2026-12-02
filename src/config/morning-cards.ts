/**
 * Mobile morning cards (PRD #1788). stg-only; unset = off (no-op).
 * Non-secret settings: flag + comma-separated test account user ids, hidden goal cells.
 */
import { z } from 'zod';

const flagFromEnv = z.preprocess((v) => {
  if (v == null) return false;
  const s = String(v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}, z.boolean());

const idListFromEnv = z.preprocess((v) => {
  if (v == null) return [];
  return String(v)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}, z.array(z.string()));

export const morningCardsEnvSchema = z.object({
  MOBILE_MORNING_CARDS: flagFromEnv,
  MORNING_CARDS_TEST_USER_IDS: idListFromEnv,
  /** stg only (chart staging values): accounts that may set a virtual "today" for repeat tests. */
  MORNING_VIRTUAL_DAY_USER_IDS: idListFromEnv,
  /** Shared brief (2026-11-14): the one account whose morning_pages rows every signed-in user reads. Unset = own rows. */
  MORNING_BRIEF_OWNER_ID: z.preprocess((v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s === '' ? null : s;
  }, z.string().uuid().nullable()),
  /** Accounts that keep the experiment UI (video batches, viewing order). Also needs the test list. */
  MORNING_EXPERIMENT_USER_IDS: idListFromEnv,
  /**
   * Goal cell labels no reader is shown (usability test 2026-11-26: briefs exist for 5 of the 8
   * domains). Comma list, e.g. "학습/교육,건강/피트니스". Unset = every cell (the earlier behaviour).
   */
  MORNING_HIDDEN_CELLS: idListFromEnv,
  /**
   * Brief persona (decision 2026-11-30): the accounts whose pages a reader with that persona reads
   * in the persona cells. JSON, e.g. {"independent":"<uuid>","company":"<uuid>"}; either key may be
   * left out. Unset or empty = no persona owner yet (everyone reads MORNING_BRIEF_OWNER_ID).
   */
  MORNING_BRIEF_PERSONA_OWNERS: z.preprocess(
    (v) => {
      if (v == null) return {};
      const s = String(v).trim();
      if (s === '') return {};
      try {
        return JSON.parse(s) as unknown;
      } catch {
        return s; // not JSON: the object schema refuses it, like any other bad value
      }
    },
    z
      .object({
        independent: z.string().uuid().optional(),
        company: z.string().uuid().optional(),
      })
      .strict()
  ),
});

/** Brief personas other than the default (general = no row, the shared owner's pages). */
export const BRIEF_PERSONA_KINDS = ['independent', 'company'] as const;
export type BriefPersonaKind = (typeof BRIEF_PERSONA_KINDS)[number];
/** What a reader can choose; 'general' is the default and is stored as no row. */
export const BRIEF_PERSONAS = ['general', ...BRIEF_PERSONA_KINDS] as const;
export type BriefPersona = (typeof BRIEF_PERSONAS)[number];

/**
 * The goal cells whose brief depends on the persona (decision 2026-11-30): 비즈니스, 학습,
 * 인간관계, 창작. The other four are the same for everyone. Labels as in FEED_CELLS
 * (src/modules/morning-feed/feed.ts) and DOMAIN_LABEL_KO (src/config/domains.ts).
 */
export const BRIEF_PERSONA_CELLS: readonly string[] = Object.freeze([
  '비즈니스/커리어',
  '학습/교육',
  '인간관계/커뮤니티',
  '창작/예술',
]);

export interface MorningCardsConfig {
  enabled: boolean;
  testUserIds: readonly string[];
  virtualDayUserIds: readonly string[];
  /** Account whose pages everyone reads; null = each user reads their own. */
  briefOwnerId: string | null;
  experimentUserIds: readonly string[];
  /** Goal cell labels hidden from every reader; empty = all shown. */
  hiddenCells: readonly string[];
  /** Persona -> the account whose pages that persona reads in the persona cells; absent = none. */
  personaOwners: Readonly<Partial<Record<BriefPersonaKind, string>>>;
}

export function getMorningCardsConfig(env: NodeJS.ProcessEnv = process.env): MorningCardsConfig {
  const parsed = morningCardsEnvSchema.parse({
    MOBILE_MORNING_CARDS: env['MOBILE_MORNING_CARDS'],
    MORNING_CARDS_TEST_USER_IDS: env['MORNING_CARDS_TEST_USER_IDS'],
    MORNING_VIRTUAL_DAY_USER_IDS: env['MORNING_VIRTUAL_DAY_USER_IDS'],
    MORNING_BRIEF_OWNER_ID: env['MORNING_BRIEF_OWNER_ID'],
    MORNING_EXPERIMENT_USER_IDS: env['MORNING_EXPERIMENT_USER_IDS'],
    MORNING_HIDDEN_CELLS: env['MORNING_HIDDEN_CELLS'],
    MORNING_BRIEF_PERSONA_OWNERS: env['MORNING_BRIEF_PERSONA_OWNERS'],
  });
  return {
    enabled: parsed.MOBILE_MORNING_CARDS,
    testUserIds: parsed.MORNING_CARDS_TEST_USER_IDS,
    virtualDayUserIds: parsed.MORNING_VIRTUAL_DAY_USER_IDS,
    briefOwnerId: parsed.MORNING_BRIEF_OWNER_ID,
    experimentUserIds: parsed.MORNING_EXPERIMENT_USER_IDS,
    hiddenCells: parsed.MORNING_HIDDEN_CELLS,
    personaOwners: parsed.MORNING_BRIEF_PERSONA_OWNERS,
  };
}

/**
 * Virtual today (decision 2026-11-14): only with the morning cards flag on, for a test user that
 * is also on the virtual-day list. The list is set in the staging chart only, so prod never has it.
 */
export function isVirtualDayUser(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!userId) return false;
  const cfg = getMorningCardsConfig(env);
  return cfg.enabled && cfg.testUserIds.includes(userId) && cfg.virtualDayUserIds.includes(userId);
}

export function isMorningCardsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return getMorningCardsConfig(env).enabled;
}

/** True only when the flag is on AND the user id is on the allowlist. */
export function isMorningCardsTestUser(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!userId) return false;
  const cfg = getMorningCardsConfig(env);
  return cfg.enabled && cfg.testUserIds.includes(userId);
}

/** Flag on AND a signed-in user (any account): may read the shared brief and send feedback/usage events. */
export function isBriefReader(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!userId) return false;
  return getMorningCardsConfig(env).enabled;
}

/** Flag on AND on the test list AND on the experiment list: keeps the experiment UI. */
export function isExperimentUser(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!userId) return false;
  const cfg = getMorningCardsConfig(env);
  return cfg.enabled && cfg.testUserIds.includes(userId) && cfg.experimentUserIds.includes(userId);
}

/** Whose morning_pages rows `viewerId` reads: the shared owner when set, else the viewer. */
export function briefOwnerFor(viewerId: string, env: NodeJS.ProcessEnv = process.env): string {
  return getMorningCardsConfig(env).briefOwnerId ?? viewerId;
}

/**
 * The brief persona setting is offered to every signed-in reader (James 2026-12-02: "모든 사용자가
 * 확인 가능해야함. 페르소나 포함"; it was the morning-cards test accounts only, decision 2026-11-30).
 * A persona cell without a persona brief still shows the general one (createBriefOwnerResolver).
 */
export function isBriefPersonaOffered(
  userId: string | null | undefined,
  _env: NodeJS.ProcessEnv = process.env
): boolean {
  return typeof userId === 'string' && userId.length > 0;
}

export function isBriefPersona(v: unknown): v is BriefPersona {
  return (BRIEF_PERSONAS as readonly unknown[]).includes(v);
}

export function isBriefPersonaCell(cell: unknown): boolean {
  return typeof cell === 'string' && BRIEF_PERSONA_CELLS.includes(cell);
}
