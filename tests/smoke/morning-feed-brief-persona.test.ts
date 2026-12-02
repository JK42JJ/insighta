import Fastify, { FastifyInstance } from 'fastify';
import { createMorningFeedRoutes } from '@/api/routes/morning-feed';
import {
  BRIEF_PERSONA_CELLS,
  getMorningCardsConfig,
  isBriefPersonaOffered,
} from '@/config/morning-cards';
import { DOMAIN_LABEL_KO } from '@/config/domains';
import { FEED_CELLS, type FeedDb } from '@/modules/morning-feed/feed';
import {
  createBriefOwnerResolver,
  readBriefPersona,
  saveBriefPersona,
} from '@/modules/morning-feed/brief-persona';
import { listPages, readHomePages } from '@/modules/morning-feed/pages';
import { USAGE_EVENT_KINDS } from '@/modules/morning-feed/brief-usage';

/* Brief persona (decision 2026-11-30): morning_brief_persona, owner resolution, GET/PUT /persona. */

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '44444444-4444-4444-8444-444444444444';
const GENERAL = '22222222-2222-4222-8222-222222222222';
const INDEPENDENT = '33333333-3333-4333-8333-333333333333';
const COMPANY = '55555555-5555-4555-8555-555555555555';
const BIZ = '비즈니스/커리어';
const TECH = '기술/개발';
const DATE = '2026-11-29';
const NOW = new Date('2026-11-30T03:00:00Z');
const BASE = '/api/v1/morning-feed';

const ENV_KEYS = [
  'MOBILE_MORNING_CARDS',
  'MORNING_CARDS_TEST_USER_IDS',
  'MORNING_BRIEF_OWNER_ID',
  'MORNING_BRIEF_PERSONA_OWNERS',
] as const;

interface Call {
  sql: string;
  params: unknown[];
}

/** A db that knows a persona row and which owners have which pages. */
function fakeDb(opts: {
  persona?: string | null;
  /** owner -> cell -> dates with a visible page */
  pages?: Record<string, Record<string, string[]>>;
}) {
  const calls: Call[] = [];
  const db: FeedDb = {
    $queryRawUnsafe: jest.fn(async (sql: string, ...params: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('morning_brief_persona')) {
        return (opts.persona ? [{ persona: opts.persona }] : []) as never;
      }
      if (sql.includes('SELECT 1 AS one FROM public.morning_pages')) {
        const [owner, cell, date] = params as [string, string, string];
        return ((opts.pages?.[owner]?.[cell] ?? []).includes(date) ? [{ one: 1 }] : []) as never;
      }
      return [] as never;
    }),
    $executeRawUnsafe: jest.fn(async (sql: string, ...params: unknown[]) => {
      calls.push({ sql, params });
      return 1;
    }),
  };
  return { db, calls };
}

describe('brief persona', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env['MOBILE_MORNING_CARDS'] = 'true';
    process.env['MORNING_CARDS_TEST_USER_IDS'] = USER;
    process.env['MORNING_BRIEF_OWNER_ID'] = GENERAL;
    process.env['MORNING_BRIEF_PERSONA_OWNERS'] = JSON.stringify({
      independent: INDEPENDENT,
      company: COMPANY,
    });
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  describe('config', () => {
    it('the four persona cells are goal cells as the code spells them', () => {
      const labels = FEED_CELLS.filter((c) => c.dom !== -1).map((c) => c.label);
      expect(BRIEF_PERSONA_CELLS).toEqual([
        DOMAIN_LABEL_KO.business,
        DOMAIN_LABEL_KO.learning,
        DOMAIN_LABEL_KO.social,
        DOMAIN_LABEL_KO.creative,
      ]);
      for (const c of BRIEF_PERSONA_CELLS) expect(labels).toContain(c);
    });

    it('owners: unset or empty = none; JSON with either key; anything else refused', () => {
      expect(getMorningCardsConfig({}).personaOwners).toEqual({});
      expect(getMorningCardsConfig({ MORNING_BRIEF_PERSONA_OWNERS: ' ' }).personaOwners).toEqual(
        {}
      );
      expect(
        getMorningCardsConfig({
          MORNING_BRIEF_PERSONA_OWNERS: JSON.stringify({ company: COMPANY }),
        }).personaOwners
      ).toEqual({ company: COMPANY });
      for (const bad of ['not json', '{"independent":"x"}', '{"other":"' + COMPANY + '"}']) {
        expect(() => getMorningCardsConfig({ MORNING_BRIEF_PERSONA_OWNERS: bad })).toThrow();
      }
    });

    it('offered to every signed-in reader (James 2026-12-02), never without one', () => {
      expect(isBriefPersonaOffered(USER)).toBe(true);
      expect(isBriefPersonaOffered(OTHER)).toBe(true);
      expect(isBriefPersonaOffered(null)).toBe(false);
      expect(isBriefPersonaOffered('')).toBe(false);
    });

    it('persona_change is a usage event kind', () => {
      expect(USAGE_EVENT_KINDS).toContain('persona_change');
    });
  });

  describe('owner resolution', () => {
    it('persona row + configured owner + its page exists -> the persona owner', async () => {
      const { db } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [BIZ]: [DATE] } },
      });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(BIZ, DATE, NOW)).toBe(INDEPENDENT);
    });

    it('the persona owner has no page for that cell and date -> general', async () => {
      const { db } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [BIZ]: ['2026-11-28'] } },
      });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(BIZ, DATE, NOW)).toBe(GENERAL);
    });

    it('a cell that is not a persona cell -> general, without a page read', async () => {
      const { db, calls } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [TECH]: [DATE] } },
      });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(TECH, DATE, NOW)).toBe(GENERAL);
      expect(calls).toHaveLength(0);
    });

    it('no persona row -> general', async () => {
      const { db } = fakeDb({ persona: null, pages: { [INDEPENDENT]: { [BIZ]: [DATE] } } });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(BIZ, DATE, NOW)).toBe(GENERAL);
    });

    it('a persona with no configured owner -> general', async () => {
      process.env['MORNING_BRIEF_PERSONA_OWNERS'] = JSON.stringify({ independent: INDEPENDENT });
      const { db } = fakeDb({ persona: 'company', pages: { [COMPANY]: { [BIZ]: [DATE] } } });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(BIZ, DATE, NOW)).toBe(GENERAL);
    });

    it('nothing configured: no db read at all', async () => {
      delete process.env['MORNING_BRIEF_PERSONA_OWNERS'];
      const a = fakeDb({ persona: 'independent', pages: { [INDEPENDENT]: { [BIZ]: [DATE] } } });
      expect(await createBriefOwnerResolver(a.db, USER).ownerFor(BIZ, DATE, NOW)).toBe(GENERAL);
      expect(a.calls).toHaveLength(0);
    });

    it('any signed-in reader who chose a persona reads its brief (2026-12-02)', async () => {
      process.env['MORNING_BRIEF_PERSONA_OWNERS'] = JSON.stringify({ independent: INDEPENDENT });
      const b = fakeDb({ persona: 'independent', pages: { [INDEPENDENT]: { [BIZ]: [DATE] } } });
      expect(await createBriefOwnerResolver(b.db, OTHER).ownerFor(BIZ, DATE, NOW)).toBe(
        INDEPENDENT
      );
    });

    it('reads the persona once per resolver', async () => {
      const { db, calls } = fakeDb({ persona: 'company', pages: { [COMPANY]: { [BIZ]: [DATE] } } });
      const r = createBriefOwnerResolver(db, USER);
      await r.ownerFor(BIZ, DATE, NOW);
      await r.ownerFor('창작/예술', DATE, NOW);
      await r.candidateFor('학습/교육');
      expect(calls.filter((c) => c.sql.includes('morning_brief_persona'))).toHaveLength(1);
    });

    it('a lazy clock is read only when a page has to be looked up', async () => {
      const { db } = fakeDb({ persona: 'company', pages: { [COMPANY]: { [BIZ]: [DATE] } } });
      const clock = jest.fn(async () => NOW);
      const r = createBriefOwnerResolver(db, USER);
      expect(await r.ownerFor(TECH, DATE, clock)).toBe(GENERAL);
      expect(clock).not.toHaveBeenCalled();
      expect(await r.ownerFor(BIZ, DATE, clock)).toBe(COMPANY);
      expect(clock).toHaveBeenCalledTimes(1);
    });
  });

  describe('home and past list per cell', () => {
    const row = (cell: string, date: string, headline: string) => ({
      cell,
      seen_date: date,
      headline,
      core: [],
      note: [],
      videos: [],
    });

    it('the home takes the persona owner newest page in its cells when it is not older', async () => {
      const db: FeedDb = {
        $queryRawUnsafe: jest.fn(async (sql: string, ...params: unknown[]) => {
          if (!sql.includes('DISTINCT ON')) return [] as never;
          if (params[0] === GENERAL) {
            return [
              row(BIZ, DATE, 'general biz'),
              row(TECH, DATE, 'general tech'),
              row('창작/예술', DATE, 'general art'),
            ] as never;
          }
          // the persona owner: a page of the same day for biz, an older one for art
          return [row(BIZ, DATE, 'own biz'), row('창작/예술', '2026-11-28', 'own art')] as never;
        }),
        $executeRawUnsafe: jest.fn(),
      };
      const home = await readHomePages(db, USER, NOW, GENERAL, {
        ownerId: INDEPENDENT,
        cells: BRIEF_PERSONA_CELLS,
      });
      const all = [home.current, ...home.others].map((p) => p?.headline);
      expect(all).toEqual(expect.arrayContaining(['own biz', 'general tech', 'general art']));
      expect(all).not.toContain('general biz');
      expect(all).not.toContain('own art');
    });

    it('the past list: a day the persona owner has is its page, the other days the shared', async () => {
      const db: FeedDb = {
        $queryRawUnsafe: jest.fn(
          async (_sql: string, ...params: unknown[]) =>
            (params[0] === GENERAL
              ? [
                  { seen_date: '2026-11-29', headline: 'g29' },
                  { seen_date: '2026-11-28', headline: 'g28' },
                ]
              : [{ seen_date: '2026-11-29', headline: 'own29' }]) as never
        ),
        $executeRawUnsafe: jest.fn(),
      };
      expect(await listPages(db, USER, BIZ, NOW, GENERAL, INDEPENDENT)).toEqual([
        { seen_date: '2026-11-29', headline: 'own29' },
        { seen_date: '2026-11-28', headline: 'g28' },
      ]);
    });
  });

  describe('store', () => {
    it('reads the row; no row or an unknown value = general', async () => {
      expect(await readBriefPersona(fakeDb({ persona: 'company' }).db, USER)).toBe('company');
      expect(await readBriefPersona(fakeDb({ persona: null }).db, USER)).toBe('general');
      expect(await readBriefPersona(fakeDb({ persona: 'x' }).db, USER)).toBe('general');
    });

    it('general deletes the row; a persona upserts it as self', async () => {
      const { db, calls } = fakeDb({});
      await saveBriefPersona(db, USER, 'general');
      await saveBriefPersona(db, USER, 'independent');
      expect(calls[0]!.sql).toContain('DELETE FROM public.morning_brief_persona');
      expect(calls[0]!.params).toEqual([USER]);
      expect(calls[1]!.sql).toContain('ON CONFLICT (user_id)');
      expect(calls[1]!.sql).toContain("'self'");
      expect(calls[1]!.params).toEqual([USER, 'independent']);
    });
  });

  describe('routes', () => {
    async function build(db: FeedDb, user: string | null = USER): Promise<FastifyInstance> {
      const app = Fastify();
      app.decorate('authenticate', async (request: any, reply: any) => {
        if (!user) return reply.code(401).send({ status: 'error', error: 'unauthenticated' });
        request.user = { userId: user };
      });
      await app.register(createMorningFeedRoutes({ getDb: () => db }), { prefix: BASE });
      return app;
    }
    const put = (app: FastifyInstance, persona: unknown) =>
      app.inject({ method: 'PUT', url: `${BASE}/persona`, payload: { persona } });

    it('unauthenticated: GET and PUT 401', async () => {
      const app = await build(fakeDb({}).db, null);
      expect((await app.inject({ method: 'GET', url: `${BASE}/persona` })).statusCode).toBe(401);
      expect((await put(app, 'company')).statusCode).toBe(401);
      await app.close();
    });

    it('GET answers the stored persona and offered', async () => {
      const app = await build(fakeDb({ persona: 'company' }).db);
      const res = await app.inject({ method: 'GET', url: `${BASE}/persona` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ok', data: { persona: 'company', offered: true } });
      await app.close();
    });

    it('any signed-in reader: GET their persona and offered, PUT saves (2026-12-02)', async () => {
      const { db } = fakeDb({ persona: 'company' });
      const app = await build(db, OTHER);
      const res = await app.inject({ method: 'GET', url: `${BASE}/persona` });
      expect(res.json()).toEqual({ status: 'ok', data: { persona: 'company', offered: true } });
      expect((await put(app, 'independent')).statusCode).toBe(200);
      await app.close();
    });

    it('PUT: an invalid value 400 and nothing written; general deletes the row', async () => {
      const { db, calls } = fakeDb({});
      const app = await build(db);
      for (const bad of ['admin', '', null, 3, ['company']]) {
        expect((await put(app, bad)).statusCode).toBe(400);
      }
      expect(calls).toHaveLength(0);
      const res = await put(app, 'general');
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ok', data: { persona: 'general', offered: true } });
      expect(calls).toHaveLength(1);
      expect(calls[0]!.sql).toContain('DELETE FROM public.morning_brief_persona');
      expect((await put(app, 'independent')).statusCode).toBe(200);
      expect(calls[1]!.sql).toContain('INSERT INTO public.morning_brief_persona');
      await app.close();
    });

    it('GET /pages reads the persona owner page; a brief event records that owner', async () => {
      const { db, calls } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [BIZ]: [DATE] } },
      });
      const app = await build(db);
      const q = `cell=${encodeURIComponent(BIZ)}&date=${DATE}`;
      await app.inject({ method: 'GET', url: `${BASE}/pages?${q}` });
      const read = calls.find((c) => c.sql.includes('SELECT p.cell'));
      expect(read?.params[0]).toBe(INDEPENDENT);

      const ev = await app.inject({
        method: 'POST',
        url: `${BASE}/events`,
        payload: { kind: 'headline_select', cell: BIZ, date: DATE },
      });
      expect(ev.statusCode).toBe(204);
      const insert = calls.find((c) => c.sql.includes('INSERT INTO public.morning_usage_events'));
      expect(insert?.params[6]).toBe(INDEPENDENT);
      await app.close();
    });

    it('a brief event of a non-persona cell records the shared owner', async () => {
      const { db, calls } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [TECH]: [DATE] } },
      });
      const app = await build(db);
      await app.inject({
        method: 'POST',
        url: `${BASE}/events`,
        payload: { kind: 'headline_select', cell: TECH, date: DATE },
      });
      const insert = calls.find((c) => c.sql.includes('INSERT INTO public.morning_usage_events'));
      expect(insert?.params[6]).toBe(GENERAL);
      await app.close();
    });
  });
});
