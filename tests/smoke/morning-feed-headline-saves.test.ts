import {
  readHeadlineSaves,
  setHeadlineSave,
  HEADLINE_SAVES_MAX,
} from '@/modules/morning-feed/headline-saves';
import { FeedValidationError, type FeedDb } from '@/modules/morning-feed/feed';

/*
 * Home bookmark (design v9, James 2026-12-04): morning_headline_saves holds a row while a reader's
 * headline is saved. In-memory stand-in for the two tables the module reads and writes.
 */

export {};

const USER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-04T03:00:00Z');
const CELL = '기술/개발';
const DATE = '2026-12-04';

function store(opts: { pageShown: boolean }) {
  const saves = new Set<string>();
  const sqls: string[] = [];
  const db: FeedDb = {
    $queryRawUnsafe: jest.fn(async (sql: string, ...args: unknown[]) => {
      sqls.push(sql);
      if (sql.includes('FROM public.morning_pages')) {
        // the brief is looked up under its owner, shown only
        const ok = opts.pageShown && args[0] === OWNER && sql.includes('hidden_at IS NULL');
        return (ok ? [{ one: 1 }] : []) as never;
      }
      if (sql.includes('FROM public.morning_headline_saves')) {
        return [...saves]
          .filter((k) => k.startsWith(String(args[0]) + '|'))
          .map((k) => {
            const [, cell, seen_date] = k.split('|');
            return { cell, seen_date };
          }) as never;
      }
      return [] as never;
    }),
    $executeRawUnsafe: jest.fn(async (sql: string, ...args: unknown[]) => {
      sqls.push(sql);
      const key = args.slice(0, 3).join('|');
      if (sql.includes('INSERT INTO public.morning_headline_saves')) {
        const had = saves.has(key);
        saves.add(key);
        return had ? 0 : 1;
      }
      if (sql.includes('DELETE FROM public.morning_headline_saves')) {
        return saves.delete(key) ? 1 : 0;
      }
      return 0;
    }),
  };
  return { db, saves, sqls };
}

describe('headline saves', () => {
  it('save, read back, save again (no second row), unsave', async () => {
    const { db, saves } = store({ pageShown: true });
    const r = await setHeadlineSave(db, USER, OWNER, { cell: CELL, date: DATE, on: true }, NOW);
    expect(r).toEqual({ cell: CELL, seen_date: DATE, on: true });
    await setHeadlineSave(db, USER, OWNER, { cell: CELL, date: DATE, on: true }, NOW);
    expect(saves.size).toBe(1);
    expect(await readHeadlineSaves(db, USER)).toEqual([{ cell: CELL, seen_date: DATE }]);
    await setHeadlineSave(db, USER, OWNER, { cell: CELL, date: DATE, on: false }, NOW);
    expect(await readHeadlineSaves(db, USER)).toEqual([]);
  });

  it('a hidden or missing brief cannot be saved and nothing is written', async () => {
    const { db, sqls } = store({ pageShown: false });
    await expect(
      setHeadlineSave(db, USER, OWNER, { cell: CELL, date: DATE, on: true }, NOW)
    ).rejects.toThrow(FeedValidationError);
    expect(sqls.some((s) => s.includes('INSERT INTO public.morning_headline_saves'))).toBe(false);
  });

  it('refuses bad input and a future date', async () => {
    const { db } = store({ pageShown: true });
    const bad = [
      { cell: '없는 분야', date: DATE, on: true },
      { cell: CELL, date: '2026-13-01', on: true },
      { cell: CELL, date: DATE, on: 'yes' },
      { cell: CELL, date: '2026-12-05', on: true },
    ];
    for (const b of bad) {
      await expect(setHeadlineSave(db, USER, OWNER, b, NOW)).rejects.toThrow(FeedValidationError);
    }
  });

  it('unsaving needs no brief (a brief hidden later can still be taken off)', async () => {
    const { db, saves } = store({ pageShown: false });
    saves.add([USER, CELL, DATE].join('|'));
    await setHeadlineSave(db, USER, OWNER, { cell: CELL, date: DATE, on: false }, NOW);
    expect(saves.size).toBe(0);
  });

  it('reads are capped and newest first', async () => {
    const { db, sqls } = store({ pageShown: true });
    await readHeadlineSaves(db, USER);
    const read = sqls.find((s) => s.includes('FROM public.morning_headline_saves'))!;
    expect(read).toContain('ORDER BY seen_date DESC');
    expect(read).toContain('LIMIT ' + HEADLINE_SAVES_MAX);
  });
});
