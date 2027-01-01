/**
 * Mobile morning cards (PRD #1788). stg-only; unset = off (no-op).
 * Non-secret settings: flag + comma-separated test account user ids, hidden goal cells.
 */
import { z } from 'zod';
import { DOMAIN_LABEL_KO, DOMAIN_SLUGS, type DomainSlug } from './domains';

const flagFromEnv = z.preprocess((v) => {
  if (v == null) return false;
  const s = String(v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}, z.boolean());

/** JSON object from an env value; unset or empty = {}. Not JSON: handed on so the schema refuses it. */
const jsonObjectFromEnv = (v: unknown): unknown => {
  if (v == null) return {};
  const s = String(v).trim();
  if (s === '') return {};
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return s;
  }
};

/** The default persona: stored as no row, never an owner or a label key. */
export const BRIEF_PERSONA_GENERAL = 'general';
/** A persona id as it is stored (morning_brief_persona.persona, varchar(16) + CHECK in 015). */
export const BRIEF_PERSONA_ID_PATTERN = /^[a-z][a-z0-9_-]{0,15}$/;
export const BRIEF_PERSONA_LABEL_MAX = 20;
/** Personas a reader may add for themselves (morning_brief_user_personas), and their id shape. */
export const BRIEF_USER_PERSONA_MAX = 5;
/**
 * How many days older than the shared page a persona owner's newest page of a cell may be and
 * still be the one shown (2026-12-19: the same article under two personas is a defect; until the
 * persona's page of the day arrives its page of the day before is shown, not the shared one).
 */
export const BRIEF_PERSONA_PAGE_LAG_DAYS = 1;
export const BRIEF_USER_PERSONA_SLUG_PATTERN = /^u-[0-9a-f]{10}$/;
export const BRIEF_USER_PERSONA_SLUG_HEX_BYTES = 5;
export const BRIEF_PERSONA_DESCRIPTION_MAX = 40;
/** Longest name a persona gives one of its eight cells (its own sub-topic shown in the field's place). */
export const BRIEF_PERSONA_CELL_NAME_MAX = 24;

const personaIdFromEnv = z
  .string()
  .regex(BRIEF_PERSONA_ID_PATTERN)
  .refine((id) => id !== BRIEF_PERSONA_GENERAL, { message: 'general is not a persona key' });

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
   * in the persona cells. JSON, {"<persona id>":"<uuid>"}; any id matching BRIEF_PERSONA_ID_PATTERN
   * except 'general' (2026-12-18: a persona is added here, without a code change). Unset or empty
   * = no persona owner yet (everyone reads MORNING_BRIEF_OWNER_ID).
   */
  MORNING_BRIEF_PERSONA_OWNERS: z.preprocess(
    jsonObjectFromEnv,
    z.record(personaIdFromEnv, z.string().uuid())
  ),
  /**
   * What the reader sees for a persona (2026-12-18): JSON,
   * {"<id>":{"label":"...","description":"..."}}. An id here is offered even before it has an
   * owner; a built-in id here replaces the built-in words. Unset or empty = the built-ins only.
   */
  MORNING_BRIEF_PERSONA_LABELS: z.preprocess(
    jsonObjectFromEnv,
    z.record(
      personaIdFromEnv,
      z
        .object({
          label: z.string().min(1).max(BRIEF_PERSONA_LABEL_MAX),
          description: z.string().max(BRIEF_PERSONA_DESCRIPTION_MAX).default(''),
          // 2026-12-19 (James): a persona is one topic broken into eight sub-topics of its own
          // (AI 개발자: 아키텍처, 워크플로 ...), not the general eight fields under another name.
          // Goal cell label -> the name this persona shows in that cell's place.
          cells: z
            .record(z.string().min(1), z.string().min(1).max(BRIEF_PERSONA_CELL_NAME_MAX))
            .optional(),
        })
        .strict()
    )
  ),
});

/**
 * A persona id. The list is data (2026-12-18): 'general', the built-ins and every id configured in
 * MORNING_BRIEF_PERSONA_OWNERS or MORNING_BRIEF_PERSONA_LABELS (briefPersonaOptions).
 */
export type BriefPersona = string;

/** What a reader is shown for one persona. */
export interface BriefPersonaLabel {
  label: string;
  description: string;
  /** Goal cell label -> this persona's own name for that cell; absent = the field names. */
  cells?: Readonly<Record<string, string>>;
}
export interface BriefPersonaOption extends BriefPersonaLabel {
  value: BriefPersona;
}

const GENERAL_OPTION: BriefPersonaOption = Object.freeze({
  value: BRIEF_PERSONA_GENERAL,
  label: '일반',
  // James, 2026-12-01
  description: '기본 8개 분야',
});

/** The personas offered with nothing configured, in the order they are shown after 'general'. */
const BUILT_IN_PERSONA_LABELS: Readonly<Record<string, BriefPersonaLabel>> = Object.freeze({
  independent: { label: '창업가', description: '가게 운영 · 외주 · 창업 · 강의' },
  company: { label: '직장인', description: '취업 준비 · 직장 생활 · 이직' },
  // 2026-12-19 (James): a persona is named as a person (창업가, 직장인, 취준생, 작가 ...), not as an activity.
  // Further ones (staging: agentic, 'AI 개발자') are data: MORNING_BRIEF_PERSONA_OWNERS and _LABELS.
});

/** The one domain without a brief: FEED_CELLS (src/modules/morning-feed/feed.ts) has no cell for it. */
const DOMAIN_WITHOUT_BRIEF: DomainSlug = 'mind';

/**
 * The goal cells whose brief depends on the persona: all eight (2026-12-18; four of them since
 * decision 2026-11-30). Labels from DOMAIN_LABEL_KO, the same as the goal cells of FEED_CELLS
 * (feed.ts imports this module, so the list is built from the domain config instead).
 */
export const BRIEF_PERSONA_CELLS: readonly string[] = Object.freeze(
  DOMAIN_SLUGS.filter((slug) => slug !== DOMAIN_WITHOUT_BRIEF).map((slug) => DOMAIN_LABEL_KO[slug])
);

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
  personaOwners: Readonly<Record<string, string>>;
  /** Persona -> its words from MORNING_BRIEF_PERSONA_LABELS (the built-ins are not in here). */
  personaLabels: Readonly<Record<string, BriefPersonaLabel>>;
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
    MORNING_BRIEF_PERSONA_LABELS: env['MORNING_BRIEF_PERSONA_LABELS'],
  });
  return {
    enabled: parsed.MOBILE_MORNING_CARDS,
    testUserIds: parsed.MORNING_CARDS_TEST_USER_IDS,
    virtualDayUserIds: parsed.MORNING_VIRTUAL_DAY_USER_IDS,
    briefOwnerId: parsed.MORNING_BRIEF_OWNER_ID,
    experimentUserIds: parsed.MORNING_EXPERIMENT_USER_IDS,
    hiddenCells: parsed.MORNING_HIDDEN_CELLS,
    personaOwners: parsed.MORNING_BRIEF_PERSONA_OWNERS,
    personaLabels: parsed.MORNING_BRIEF_PERSONA_LABELS,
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

/**
 * The personas a reader can choose, as they are shown: general, the built-ins, then every other id
 * that has an owner or a label configured (sorted). An id without configured words shows its id.
 */
export function briefPersonaOptions(env: NodeJS.ProcessEnv = process.env): BriefPersonaOption[] {
  const { personaOwners, personaLabels } = getMorningCardsConfig(env);
  const builtIn = Object.keys(BUILT_IN_PERSONA_LABELS);
  const configured = [...new Set([...Object.keys(personaOwners), ...Object.keys(personaLabels)])]
    .filter((id) => !builtIn.includes(id))
    .sort();
  return [
    GENERAL_OPTION,
    ...[...builtIn, ...configured].map((value) => ({
      value,
      ...(personaLabels[value] ??
        BUILT_IN_PERSONA_LABELS[value] ?? { label: value, description: '' }),
    })),
  ];
}

/** True for a persona of the current list (briefPersonaOptions). */
export function isBriefPersona(
  v: unknown,
  env: NodeJS.ProcessEnv = process.env
): v is BriefPersona {
  return typeof v === 'string' && briefPersonaOptions(env).some((o) => o.value === v);
}

export function isBriefPersonaCell(cell: unknown): boolean {
  return typeof cell === 'string' && BRIEF_PERSONA_CELLS.includes(cell);
}
