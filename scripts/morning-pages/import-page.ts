/**
 * Import one morning page (JSON) into public.morning_pages.
 *
 *   STG_DIRECT_URL=... STG_PROJECT_REF=... npx tsx scripts/morning-pages/import-page.ts \
 *     --file page.json --user-email someone@example.com [--write]
 *   STG_DIRECT_URL=... STG_PROJECT_REF=... npx tsx scripts/morning-pages/import-page.ts \
 *     --file page.json --user-id 00000000-0000-0000-0000-000000000000 [--write]
 *   PROD_DIRECT_URL=... PROD_PROJECT_REF=... npx tsx scripts/morning-pages/import-page.ts \
 *     --file page.json --user-id 00000000-0000-0000-0000-000000000000 [--write]
 *
 * The owner is named by exactly one of --user-email (looked up in auth.users) or --user-id (a
 * uuid written as given). --user-id is for owners that have no auth.users account: the brief
 * persona owners of the chart (morningCards.personaOwners), whose rows are read as that
 * persona's pages. A uuid is any 8-4-4-4-12 hex form; the version is not checked (auth users are
 * v4, the persona owners are v5).
 *
 * Default is a preview: nothing is written. --write upserts the row and reads it back.
 * The target is chosen by the env pair: STG_DIRECT_URL + STG_PROJECT_REF (staging, unchanged) or
 * PROD_DIRECT_URL + PROD_PROJECT_REF (production). The URL is refused unless it names its own
 * project (postgres.<ref>:), and PROD_PROJECT_REF must differ from STG_PROJECT_REF when that is
 * also set. Mixing the two pairs, or giving neither, is refused. The URL and password are never
 * printed. With hide-page.ts / unhide-page.ts (staging only) this is a writer of morning_pages;
 * a re-import never clears hidden_at / hidden_reason (a withdrawn brief stays withdrawn).
 */
import { readFileSync } from 'fs';
import { isDeepStrictEqual } from 'util';
import { PrismaClient } from '@prisma/client';
import { validatePage, type Page } from '../../src/modules/morning-feed/pages';
import { UPSERT_PAGE_SQL } from '../../src/modules/morning-feed/pages-hide';

/** Any uuid in 8-4-4-4-12 hex: persona owners are v5, so the version nibble is not checked. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const USAGE = 'usage: --file <json> (--user-email <email> | --user-id <uuid>) [--write]';

export interface Args {
  file: string;
  /** Account email looked up in auth.users; empty when --user-id is given. */
  email: string;
  /** Owner uuid written as given; empty when --user-email is given. */
  userId: string;
  write: boolean;
}

function takeValue(argv: string[], i: number, flag: string): string {
  const v = argv[i];
  if (v === undefined || v === '' || v.startsWith('--')) {
    throw new Error(`missing value for ${flag}`);
  }
  return v;
}

export function parseArgs(argv: string[]): Args {
  let file = '';
  let email = '';
  let userId = '';
  let write = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file') file = takeValue(argv, ++i, a);
    else if (a === '--user-email') email = takeValue(argv, ++i, a);
    else if (a === '--user-id') userId = takeValue(argv, ++i, a);
    else if (a === '--write') write = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (email && userId) {
    throw new Error('--user-email and --user-id are exclusive: give exactly one of them');
  }
  if (!file || (!email && !userId)) throw new Error(USAGE);
  if (userId && !UUID_RE.test(userId)) {
    throw new Error(`--user-id must be a uuid (8-4-4-4-12 hex), got: ${JSON.stringify(userId)}`);
  }
  return { file, email, userId: userId.toLowerCase(), write };
}

export interface Target {
  name: 'staging' | 'production';
  url: string;
}

/**
 * Which database to write: staging (STG_DIRECT_URL + STG_PROJECT_REF, the original behaviour) or
 * production (PROD_DIRECT_URL + PROD_PROJECT_REF). Either URL must name its own project, the two
 * pairs never mix, and PROD_PROJECT_REF must differ from STG_PROJECT_REF when both refs are set.
 */
export function resolveTargetUrl(env: NodeJS.ProcessEnv = process.env): Target {
  const stgUrl = env['STG_DIRECT_URL'];
  const stgRef = env['STG_PROJECT_REF'];
  const prodUrl = env['PROD_DIRECT_URL'];
  const prodRef = env['PROD_PROJECT_REF'];

  if (!prodUrl && !prodRef) {
    if (!stgUrl && !stgRef) {
      throw new Error(
        'no target: set STG_DIRECT_URL and STG_PROJECT_REF (staging) or PROD_DIRECT_URL and PROD_PROJECT_REF (production)'
      );
    }
    if (!stgUrl || !stgRef) throw new Error('STG_DIRECT_URL and STG_PROJECT_REF are required');
    if (!stgUrl.includes(`postgres.${stgRef}:`)) {
      throw new Error(`STG_DIRECT_URL does not name project ${stgRef}; refusing`);
    }
    return { name: 'staging', url: stgUrl };
  }

  if (stgUrl) {
    throw new Error(
      'STG_DIRECT_URL and PROD_* are exclusive: set either STG_DIRECT_URL+STG_PROJECT_REF or PROD_DIRECT_URL+PROD_PROJECT_REF, not both'
    );
  }
  if (!prodUrl || !prodRef) {
    throw new Error('PROD_DIRECT_URL and PROD_PROJECT_REF are required together');
  }
  if (stgRef && prodRef === stgRef) {
    throw new Error(
      `PROD_PROJECT_REF equals STG_PROJECT_REF (${prodRef}); refusing to treat staging as production`
    );
  }
  if (!prodUrl.includes(`postgres.${prodRef}:`)) {
    throw new Error(`PROD_DIRECT_URL does not name project ${prodRef}; refusing`);
  }
  return { name: 'production', url: prodUrl };
}

interface ExistingRow {
  headline: string;
  core: unknown;
  note: unknown;
  videos: unknown;
}

interface Owner {
  id: string;
  /** null when the owner was given by --user-id. */
  email: string | null;
}

async function resolveOwner(db: PrismaClient, args: Args): Promise<Owner> {
  if (args.userId) return { id: args.userId, email: null };
  const users = await db.$queryRawUnsafe<Array<{ id: string; email: string }>>(
    `SELECT id::text AS id, email FROM auth.users WHERE lower(email) = lower($1)`,
    args.email
  );
  const user = users[0];
  if (!user) throw new Error('no user with that email in auth.users; stopping');
  return { id: user.id, email: user.email };
}

async function main(): Promise<void> {
  if (process.argv.slice(2).includes('--help')) {
    console.log(USAGE);
    return;
  }
  const args = parseArgs(process.argv.slice(2));
  const target = resolveTargetUrl();
  const page: Page = validatePage(JSON.parse(readFileSync(args.file, 'utf8')));
  const db = new PrismaClient({ datasourceUrl: target.url });
  try {
    const user = await resolveOwner(db, args);

    const tables = await db.$queryRawUnsafe<Array<{ ok: boolean }>>(
      `SELECT to_regclass('public.morning_pages') IS NOT NULL AS ok`
    );
    const tableReady = !!tables[0]?.ok;
    const existing = tableReady
      ? await db.$queryRawUnsafe<ExistingRow[]>(
          `SELECT headline, core, note, videos FROM public.morning_pages
            WHERE user_id = $1::uuid AND cell = $2 AND seen_date = $3::date`,
          user.id,
          page.domain,
          page.seen_date
        )
      : [];
    console.log(`target:      ${target.name}`);
    console.log(`mode:        ${args.write ? 'WRITE' : 'preview (no write)'}`);
    console.log(
      user.email === null
        ? `user:        ${user.id} (--user-id, not looked up in auth.users)`
        : `user:        ${user.id} <${user.email}>`
    );
    console.log(`domain:      ${page.domain}`);
    console.log(`seen_date:   ${page.seen_date}`);
    console.log(`headline:    ${page.headline}`);
    const paragraphs = new Set(page.core.map((c) => c.para).filter((n) => n !== undefined)).size;
    console.log(
      `counts:      core=${page.core.length} note_sections=${page.note.length} videos=${page.videos.length}` +
        (paragraphs > 0 ? ` paragraphs=${paragraphs}` : '')
    );
    console.log(
      !tableReady
        ? 'existing:    table public.morning_pages not created yet (the deploy creates it)'
        : existing[0]
          ? `existing:    YES, will be overwritten (headline: ${existing[0].headline})`
          : 'existing:    no (new row)'
    );
    if (args.write && !tableReady) {
      throw new Error('public.morning_pages does not exist yet; deploy first, then --write');
    }
    if (!args.write) {
      console.log('preview only; re-run with --write to apply');
      return;
    }

    // UPSERT_PAGE_SQL leaves hidden_at / hidden_reason alone: a hidden page stays hidden
    await db.$executeRawUnsafe(
      UPSERT_PAGE_SQL,
      user.id,
      page.domain,
      page.seen_date,
      page.headline,
      JSON.stringify(page.core),
      JSON.stringify(page.note),
      JSON.stringify(page.videos),
      page.funnel ? JSON.stringify(page.funnel) : null
    );
    const back = await db.$queryRawUnsafe<ExistingRow[]>(
      `SELECT headline, core, note, videos FROM public.morning_pages
        WHERE user_id = $1::uuid AND cell = $2 AND seen_date = $3::date`,
      user.id,
      page.domain,
      page.seen_date
    );
    const r = back[0];
    const ok =
      !!r &&
      r.headline === page.headline &&
      isDeepStrictEqual(r.core, page.core) &&
      isDeepStrictEqual(r.note, page.note) &&
      isDeepStrictEqual(r.videos, page.videos);
    console.log(ok ? 'written; read-back matches' : 'WRITTEN BUT READ-BACK DOES NOT MATCH');
    if (!ok) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    let msg = e instanceof Error ? e.message : String(e);
    for (const url of [process.env['STG_DIRECT_URL'], process.env['PROD_DIRECT_URL']]) {
      if (url) msg = msg.split(url).join('[redacted]');
    }
    console.error(`error: ${msg}`);
    process.exit(1);
  });
}
