import Fastify, { FastifyInstance } from 'fastify';
import { createMorningFeedRoutes } from '@/api/routes/morning-feed';
import {
  BRIEF_PERSONA_CELLS,
  BRIEF_PERSONA_LABEL_MAX,
  BRIEF_USER_PERSONA_MAX,
  briefPersonaOptions,
  getMorningCardsConfig,
  isBriefPersona,
  isBriefPersonaCell,
  isBriefPersonaOffered,
} from '@/config/morning-cards';
import { DOMAIN_LABEL_KO } from '@/config/domains';
import { FEED_CELLS, type FeedDb } from '@/modules/morning-feed/feed';
import {
  addUserPersona,
  createBriefOwnerResolver,
  listUserPersonas,
  readBriefPersona,
  removeUserPersona,
  userPersonaOption,
  UserPersonaLimitError,
  saveBriefPersona,
} from '@/modules/morning-feed/brief-persona';
import { daysBetween, listPages, readHomePages } from '@/modules/morning-feed/pages';
import { USAGE_EVENT_KINDS } from '@/modules/morning-feed/brief-usage';

/* Brief persona (decision 2026-11-30): morning_brief_persona, owner resolution, GET/PUT /persona. */

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '44444444-4444-4444-8444-444444444444';
const GENERAL = '22222222-2222-4222-8222-222222222222';
const INDEPENDENT = '33333333-3333-4333-8333-333333333333';
const COMPANY = '55555555-5555-4555-8555-555555555555';
const BIZ = '비즈니스/커리어';
const TECH = '기술/개발';
/** The centre cell: on the feed, not a goal cell, so never a persona cell. */
const CENTRE = '오늘 전체';
/** A third persona, known only from the configuration (2026-12-18). */
const PARENT = '66666666-6666-4666-8666-666666666666';
const GENERAL_OPTION = { value: 'general', label: '일반', description: '기본 8개 분야' };
const BUILT_IN_OPTIONS = [
  GENERAL_OPTION,
  { value: 'independent', label: '창업가', description: '가게 운영 · 외주 · 창업 · 강의' },
  { value: 'company', label: '직장인', description: '취업 준비 · 직장 생활 · 이직' },
];
/** GET /persona custom with nothing added: what the sheet needs to add one (2026-12-18). */
const customOf = (sources: unknown[]) => ({
  max: BRIEF_USER_PERSONA_MAX,
  label_max: BRIEF_PERSONA_LABEL_MAX,
  cells: BRIEF_PERSONA_CELLS,
  sources,
  own: [],
});
/** A persona the reader added: 비즈니스 from independent, 기술 from company, the rest general. */
const OWN_SLUG = 'u-0123456789';
const OWN_ROW = {
  slug: OWN_SLUG,
  label: '내 조합',
  sources: { [BIZ]: 'independent', [TECH]: 'company' },
};
const DATE = '2026-11-29';
const NOW = new Date('2026-11-30T03:00:00Z');
const BASE = '/api/v1/morning-feed';

const ENV_KEYS = [
  'MOBILE_MORNING_CARDS',
  'MORNING_CARDS_TEST_USER_IDS',
  'MORNING_BRIEF_OWNER_ID',
  'MORNING_BRIEF_PERSONA_OWNERS',
  'MORNING_BRIEF_PERSONA_LABELS',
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
  /** rows of morning_brief_user_personas for the asking user */
  own?: Array<{ slug: string; label: string; sources: unknown }>;
}) {
  const calls: Call[] = [];
  const db: FeedDb = {
    $queryRawUnsafe: jest.fn(async (sql: string, ...params: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('count(*)') && sql.includes('morning_brief_user_personas')) {
        return [{ n: (opts.own ?? []).length }] as never;
      }
      if (sql.includes('morning_brief_user_personas')) {
        const slug = sql.includes('slug = $2') ? params[1] : null;
        return (opts.own ?? []).filter((r) => slug === null || r.slug === slug) as never;
      }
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
    delete process.env['MORNING_BRIEF_PERSONA_LABELS'];
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  describe('config', () => {
    // 2026-12-18: was four cells (business, learning, social, creative); a persona now applies to all eight
    it('all eight goal cells are persona cells, spelled as FEED_CELLS and DOMAIN_LABEL_KO spell them', () => {
      const labels = FEED_CELLS.filter((c) => c.dom !== -1).map((c) => c.label);
      expect(labels).toHaveLength(8);
      expect([...BRIEF_PERSONA_CELLS].sort()).toEqual([...labels].sort());
      for (const c of labels) {
        expect(isBriefPersonaCell(c)).toBe(true);
        expect(Object.values(DOMAIN_LABEL_KO)).toContain(c);
      }
      expect(isBriefPersonaCell(CENTRE)).toBe(false);
      expect(isBriefPersonaCell(DOMAIN_LABEL_KO.mind)).toBe(false);
      expect(isBriefPersonaCell(null)).toBe(false);
    });

    // 2026-12-18: a key other than independent/company was refused; now any well-formed id but 'general'
    it('owners: unset or empty = none; JSON of any persona id to a uuid; anything else refused', () => {
      expect(getMorningCardsConfig({}).personaOwners).toEqual({});
      expect(getMorningCardsConfig({ MORNING_BRIEF_PERSONA_OWNERS: ' ' }).personaOwners).toEqual(
        {}
      );
      expect(
        getMorningCardsConfig({
          MORNING_BRIEF_PERSONA_OWNERS: JSON.stringify({ company: COMPANY }),
        }).personaOwners
      ).toEqual({ company: COMPANY });
      expect(
        getMorningCardsConfig({
          MORNING_BRIEF_PERSONA_OWNERS: JSON.stringify({ parent: PARENT, 'side_job-2': COMPANY }),
        }).personaOwners
      ).toEqual({ parent: PARENT, 'side_job-2': COMPANY });
      for (const bad of [
        'not json',
        '[]',
        '{"independent":"x"}',
        '{"general":"' + COMPANY + '"}',
        '{"Parent":"' + COMPANY + '"}',
        '{"1st":"' + COMPANY + '"}',
        '{"a-persona-id-over-16":"' + COMPANY + '"}',
        '{"":"' + COMPANY + '"}',
      ]) {
        expect(() => getMorningCardsConfig({ MORNING_BRIEF_PERSONA_OWNERS: bad })).toThrow();
      }
    });

    it('a persona names its own eight cells: the names reach its option, too long a name is refused', () => {
      const cells = {
        '기술/개발': '아키텍처 · 오케스트레이션',
        '비즈니스/커리어': '코딩 에이전트 워크플로',
      };
      const env = {
        MORNING_BRIEF_PERSONA_LABELS: JSON.stringify({
          agentic: { label: 'AI 개발자', description: '에이전트 개발 · 연구', cells },
        }),
      };
      const options = briefPersonaOptions(env);
      expect(options.find((o) => o.value === 'agentic')?.cells).toEqual(cells);
      expect(options.find((o) => o.value === 'independent')?.cells).toBeUndefined();
      expect(() =>
        getMorningCardsConfig({
          MORNING_BRIEF_PERSONA_LABELS: JSON.stringify({
            agentic: { label: 'AI 개발자', cells: { '기술/개발': 'x'.repeat(25) } },
          }),
        })
      ).toThrow();
    });

    it('labels: unset = none; label 1..20 and description 0..40 per id; anything else refused', () => {
      expect(getMorningCardsConfig({}).personaLabels).toEqual({});
      expect(
        getMorningCardsConfig({
          MORNING_BRIEF_PERSONA_LABELS: JSON.stringify({
            parent: { label: '아이 키우기', description: '육아 · 교육' },
            student: { label: '학생' },
          }),
        }).personaLabels
      ).toEqual({
        parent: { label: '아이 키우기', description: '육아 · 교육' },
        student: { label: '학생', description: '' },
      });
      for (const bad of [
        'not json',
        '{"parent":"아이 키우기"}',
        '{"parent":{"label":""}}',
        JSON.stringify({ parent: { label: 'x'.repeat(21) } }),
        JSON.stringify({ parent: { label: 'ok', description: 'x'.repeat(41) } }),
        '{"parent":{"label":"ok","other":1}}',
        '{"general":{"label":"ok"}}',
        '{"Parent":{"label":"ok"}}',
      ]) {
        expect(() => getMorningCardsConfig({ MORNING_BRIEF_PERSONA_LABELS: bad })).toThrow();
      }
    });

    it('the list: general, the two built-ins, then every id with an owner or a label, sorted', () => {
      expect(briefPersonaOptions({})).toEqual(BUILT_IN_OPTIONS);
      const env = {
        MORNING_BRIEF_PERSONA_OWNERS: JSON.stringify({ student: PARENT, company: COMPANY }),
        MORNING_BRIEF_PERSONA_LABELS: JSON.stringify({
          parent: { label: '아이 키우기', description: '육아 · 교육' },
          company: { label: '직장인' },
        }),
      };
      expect(briefPersonaOptions(env)).toEqual([
        GENERAL_OPTION,
        BUILT_IN_OPTIONS[1],
        // a built-in id with configured words shows those
        { value: 'company', label: '직장인', description: '' },
        { value: 'parent', label: '아이 키우기', description: '육아 · 교육' },
        // an owner without words: the id stands in
        { value: 'student', label: 'student', description: '' },
      ]);
    });

    it('isBriefPersona: exactly the ids of the list', () => {
      const env = { MORNING_BRIEF_PERSONA_OWNERS: JSON.stringify({ parent: PARENT }) };
      for (const ok of ['general', 'independent', 'company', 'parent']) {
        expect(isBriefPersona(ok, env)).toBe(true);
      }
      for (const bad of ['student', 'admin', '', null, undefined, 3, ['parent']]) {
        expect(isBriefPersona(bad, env)).toBe(false);
      }
      expect(isBriefPersona('parent', {})).toBe(false);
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

    // 2026-12-18: this used 기술/개발, which is a persona cell now; the centre cell is not a goal cell
    it('a cell that is not a persona cell -> general, without a page read', async () => {
      const { db, calls } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [CENTRE]: [DATE] } },
      });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(CENTRE, DATE, NOW)).toBe(GENERAL);
      expect(calls).toHaveLength(0);
    });

    it('a cell outside the first four (기술/개발) is a persona cell too (2026-12-18)', async () => {
      const { db } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [TECH]: [DATE] } },
      });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(TECH, DATE, NOW)).toBe(INDEPENDENT);
    });

    it('a third persona known only from the configuration reads its owner (2026-12-18)', async () => {
      process.env['MORNING_BRIEF_PERSONA_OWNERS'] = JSON.stringify({ parent: PARENT });
      const { db } = fakeDb({ persona: 'parent', pages: { [PARENT]: { [BIZ]: [DATE] } } });
      const r = createBriefOwnerResolver(db, USER);
      expect(await r.ownerFor(BIZ, DATE, NOW)).toBe(PARENT);
      expect(await r.personaOwners()).toEqual([{ ownerId: PARENT, cells: BRIEF_PERSONA_CELLS }]);
    });

    it('a stored persona that is no longer configured -> general (2026-12-18)', async () => {
      const { db } = fakeDb({ persona: 'parent', pages: { [PARENT]: { [BIZ]: [DATE] } } });
      expect(await createBriefOwnerResolver(db, USER).ownerFor(BIZ, DATE, NOW)).toBe(GENERAL);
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
      // 2026-12-18: was 기술/개발 (a persona cell now)
      expect(await r.ownerFor(CENTRE, DATE, clock)).toBe(GENERAL);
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
          // the persona owner: a page of the same day for biz, an older one for art (2026-12-19:
          // more than BRIEF_PERSONA_PAGE_LAG_DAYS older; one day older now stands in, next test)
          return [row(BIZ, DATE, 'own biz'), row('창작/예술', '2026-11-27', 'own art')] as never;
        }),
        $executeRawUnsafe: jest.fn(),
      };
      const home = await readHomePages(db, USER, NOW, GENERAL, [
        { ownerId: INDEPENDENT, cells: BRIEF_PERSONA_CELLS },
      ]);
      const all = [home.current, ...home.others].map((p) => p?.headline);
      expect(all).toEqual(expect.arrayContaining(['own biz', 'general tech', 'general art']));
      expect(all).not.toContain('general biz');
      expect(all).not.toContain('own art');
    });

    it('the home keeps the persona page of the day before until its page of the day arrives', async () => {
      // 2026-12-19: from midnight until the persona pages arrived the avatar showed the shared article
      const dayBefore = new Date(Date.parse(`${DATE}T00:00:00Z`) - 86_400_000)
        .toISOString()
        .slice(0, 10);
      const db: FeedDb = {
        $queryRawUnsafe: jest.fn(async (sql: string, ...params: unknown[]) => {
          if (!sql.includes('DISTINCT ON')) return [] as never;
          return (
            params[0] === GENERAL
              ? [row(BIZ, DATE, 'general biz'), row(TECH, DATE, 'general tech')]
              : [row(BIZ, dayBefore, 'own biz of the day before')]
          ) as never;
        }),
        $executeRawUnsafe: jest.fn(),
      };
      const home = await readHomePages(db, USER, NOW, GENERAL, [
        { ownerId: INDEPENDENT, cells: BRIEF_PERSONA_CELLS },
      ]);
      const all = [home.current, ...home.others].map((p) => p?.headline);
      expect(all).toEqual(expect.arrayContaining(['own biz of the day before', 'general tech']));
      expect(all).not.toContain('general biz');
      expect(daysBetween('2026-11-29', '2026-12-01')).toBe(2);
      expect(daysBetween('2026-12-01', '2026-11-30')).toBe(-1);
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

    it('a stored id is returned while it is configured, general once it is not (2026-12-18)', async () => {
      const { db } = fakeDb({ persona: 'parent' });
      const owned = { MORNING_BRIEF_PERSONA_OWNERS: JSON.stringify({ parent: PARENT }) };
      const labelled = {
        MORNING_BRIEF_PERSONA_LABELS: JSON.stringify({ parent: { label: '아이 키우기' } }),
      };
      expect(await readBriefPersona(db, USER, owned)).toBe('parent');
      expect(await readBriefPersona(db, USER, labelled)).toBe('parent');
      expect(await readBriefPersona(db, USER, {})).toBe('general');
      expect(await readBriefPersona(db, USER)).toBe('general');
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

    // 2026-12-18: the answer also carries options (the list the account sheet draws)
    it('GET answers the stored persona, offered and the options', async () => {
      const app = await build(fakeDb({ persona: 'company' }).db);
      const res = await app.inject({ method: 'GET', url: `${BASE}/persona` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        status: 'ok',
        data: {
          persona: 'company',
          offered: true,
          options: BUILT_IN_OPTIONS,
          custom: customOf(BUILT_IN_OPTIONS),
        },
      });
      await app.close();
    });

    it('a configured third persona: in the GET options, stored by PUT; unconfigured = 400', async () => {
      process.env['MORNING_BRIEF_PERSONA_OWNERS'] = JSON.stringify({ parent: PARENT });
      process.env['MORNING_BRIEF_PERSONA_LABELS'] = JSON.stringify({
        parent: { label: '아이 키우기', description: '육아 · 교육' },
      });
      const { db, calls } = fakeDb({ persona: 'parent' });
      const app = await build(db);
      const res = await app.inject({ method: 'GET', url: `${BASE}/persona` });
      expect(res.json().data).toEqual({
        persona: 'parent',
        offered: true,
        options: [
          ...BUILT_IN_OPTIONS,
          { value: 'parent', label: '아이 키우기', description: '육아 · 교육' },
        ],
        custom: customOf([
          ...BUILT_IN_OPTIONS,
          { value: 'parent', label: '아이 키우기', description: '육아 · 교육' },
        ]),
      });
      expect((await put(app, 'student')).statusCode).toBe(400);
      const saved = await put(app, 'parent');
      expect(saved.statusCode).toBe(200);
      const insert = calls.find((c) => c.sql.includes('INSERT INTO public.morning_brief_persona'));
      expect(insert?.params).toEqual([USER, 'parent']);
      await app.close();
    });

    it('any signed-in reader: GET their persona and offered, PUT saves (2026-12-02)', async () => {
      const { db } = fakeDb({ persona: 'company' });
      const app = await build(db, OTHER);
      const res = await app.inject({ method: 'GET', url: `${BASE}/persona` });
      expect(res.json().data).toMatchObject({ persona: 'company', offered: true });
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

    // 2026-12-18: the persona owner has no page here (기술/개발 is a persona cell now, so "not a
    // persona cell" no longer describes it; the shared owner is recorded because of the missing page)
    it('a brief event of a cell the persona owner has no page for records the shared owner', async () => {
      const { db, calls } = fakeDb({
        persona: 'independent',
        pages: { [INDEPENDENT]: { [BIZ]: [DATE] } },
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

    describe('personas a reader adds (2026-12-18)', () => {
      const post = (app: FastifyInstance, payload: unknown) =>
        app.inject({ method: 'POST', url: `${BASE}/persona/custom`, payload: payload as object });
      const del = (app: FastifyInstance, value: string) =>
        app.inject({ method: 'DELETE', url: `${BASE}/persona/custom/${value}` });

      it('unauthenticated: POST and DELETE 401', async () => {
        const app = await build(fakeDb({}).db, null);
        expect((await post(app, { label: 'x' })).statusCode).toBe(401);
        expect((await del(app, OWN_SLUG)).statusCode).toBe(401);
        await app.close();
      });

      it('POST stores the name and the sources without the general ones; 201 with the option', async () => {
        const { db, calls } = fakeDb({});
        const app = await build(db);
        const res = await post(app, {
          label: '  내 조합 ',
          sources: { [BIZ]: 'independent', [TECH]: 'general' },
        });
        expect(res.statusCode).toBe(201);
        const insert = calls.find((c) =>
          c.sql.includes('INSERT INTO public.morning_brief_user_personas')
        );
        expect(insert?.params[0]).toBe(USER);
        expect(String(insert?.params[1])).toMatch(/^u-[0-9a-f]{10}$/);
        expect(insert?.params[2]).toBe('내 조합');
        expect(JSON.parse(String(insert?.params[3]))).toEqual({ [BIZ]: 'independent' });
        expect(res.json().data.option).toEqual({
          value: insert?.params[1],
          label: '내 조합',
          description: '창업가',
        });
        await app.close();
      });

      it('POST: a bad name, an unknown cell or an unknown source 400 and nothing written', async () => {
        const { db, calls } = fakeDb({});
        const app = await build(db);
        for (const bad of [
          {},
          { label: ' ' },
          { label: 'x'.repeat(BRIEF_PERSONA_LABEL_MAX + 1) },
          { label: 'ok', sources: { 없는칸: 'independent' } },
          { label: 'ok', sources: { [BIZ]: 'student' } },
          { label: 'ok', sources: ['independent'] },
        ]) {
          expect((await post(app, bad)).statusCode).toBe(400);
        }
        expect(calls.some((c) => c.sql.includes('INSERT'))).toBe(false);
        await app.close();
      });

      it('POST at the limit 409', async () => {
        const own = Array.from({ length: BRIEF_USER_PERSONA_MAX }, (_, i) => ({
          slug: `u-000000000${i}`,
          label: `p${i}`,
          sources: {},
        }));
        const { db } = fakeDb({ own });
        await expect(addUserPersona(db, USER, { label: 'one more' })).rejects.toBeInstanceOf(
          UserPersonaLimitError
        );
        const app = await build(db);
        expect((await post(app, { label: 'one more' })).statusCode).toBe(409);
        await app.close();
      });

      it('GET lists the added persona after the base ones and in custom.own; PUT stores it', async () => {
        const { db, calls } = fakeDb({ persona: OWN_SLUG, own: [OWN_ROW] });
        const app = await build(db);
        const data = (await app.inject({ method: 'GET', url: `${BASE}/persona` })).json().data;
        expect(data.persona).toBe(OWN_SLUG);
        expect(data.options).toEqual([
          ...BUILT_IN_OPTIONS,
          { value: OWN_SLUG, label: '내 조합', description: '창업가 · 직장인' },
        ]);
        expect(data.custom.own).toEqual([
          { value: OWN_SLUG, label: '내 조합', sources: OWN_ROW.sources },
        ]);
        expect((await put(app, OWN_SLUG)).statusCode).toBe(200);
        expect((await put(app, 'u-ffffffffff')).statusCode).toBe(400);
        const insert = calls.find((c) =>
          c.sql.includes('INSERT INTO public.morning_brief_persona')
        );
        expect(insert?.params).toEqual([USER, OWN_SLUG]);
        await app.close();
      });

      it('DELETE removes the persona and the choice of it; an unknown one 404', async () => {
        const { db, calls } = fakeDb({ own: [OWN_ROW] });
        const app = await build(db);
        expect((await del(app, 'not-a-slug')).statusCode).toBe(404);
        expect((await del(app, OWN_SLUG)).statusCode).toBe(200);
        const sqls = calls.map((c) => c.sql);
        expect(sqls.some((q) => q.includes('DELETE FROM public.morning_brief_user_personas'))).toBe(
          true
        );
        expect(sqls.some((q) => q.includes('DELETE FROM public.morning_brief_persona '))).toBe(
          true
        );
        expect(await removeUserPersona(db, USER, 'u-zzzzzzzzzz')).toBe(false);
        await app.close();
      });

      it('each cell reads the owner of its source; a cell without a source reads general', async () => {
        const { db } = fakeDb({
          persona: OWN_SLUG,
          own: [OWN_ROW],
          pages: {
            [INDEPENDENT]: { [BIZ]: [DATE], [TECH]: [DATE] },
            [COMPANY]: { [TECH]: [DATE] },
          },
        });
        const r = createBriefOwnerResolver(db, USER);
        expect(await r.ownerFor(BIZ, DATE, NOW)).toBe(INDEPENDENT);
        expect(await r.ownerFor(TECH, DATE, NOW)).toBe(COMPANY);
        expect(await r.ownerFor('창작/예술', DATE, NOW)).toBe(GENERAL);
        expect(await r.personaOwners()).toEqual([
          { ownerId: INDEPENDENT, cells: [BIZ] },
          { ownerId: COMPANY, cells: [TECH] },
        ]);
      });

      it('a stored choice of a removed persona reads as general', async () => {
        const { db } = fakeDb({ persona: OWN_SLUG, own: [] });
        expect(await readBriefPersona(db, USER)).toBe('general');
        expect(await listUserPersonas(db, USER)).toEqual([]);
      });

      it('the words of an added persona with no source are the general ones', () => {
        expect(userPersonaOption({ value: OWN_SLUG, label: 'a', sources: {} }).description).toBe(
          GENERAL_OPTION.description
        );
      });
    });
  });
});
