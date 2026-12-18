import { describe, expect, it } from 'vitest';

import type { MorningPage } from '@/features/morning-cards/api';
import {
  briefKey,
  citedPlaces,
  clock,
  editionFields,
  emptyRecord,
  evidenceRows,
  factsOf,
  fullDays,
  minutesLabel,
  parseRecord,
  personaResultText,
  personaRows,
  READ_CHARS_PER_MIN,
  READ_DAYS_MAX,
  readMinutes,
  shiftDay,
  shortDate,
  sourcedCount,
  sourcedLine,
  tickAt,
  videoSeconds,
  weekOf,
  withRead,
} from '@/features/edition/edition-model';

const page = (over: Partial<MorningPage> = {}): MorningPage => ({
  domain: 'A',
  seen_date: '2026-12-17',
  headline: '헤드라인',
  core: [
    { text: '첫 문장이다.', sources: [{ video_id: 'v1', t: 300 }], para: 1 },
    {
      text: '둘째 문장이다.',
      sources: [
        { video_id: 'v1', t: 340 },
        { video_id: 'v2', t: 0 },
      ],
      para: 1,
    },
    { text: '셋째 문장이다.', sources: [], para: 2 },
  ],
  note: [],
  videos: [
    { video_id: 'v1', title: 'T1', channel: 'C1', useful_for: '', duration_sec: 600 },
    { video_id: 'v2', title: 'T2', channel: 'C2', useful_for: '', duration_sec: 1200 },
    { video_id: 'v3', title: 'T3', channel: 'C3', useful_for: '' },
  ],
  ...over,
});

const cells = [
  { label: 'A', short: '가', dom: 0 },
  { label: '오늘 전체', short: '오늘 전체', dom: -1 },
  { label: 'B', short: '나', dom: 0 },
  { label: 'C', short: '', dom: 0 },
];

describe('editionFields', () => {
  it('numbers the goal fields in order, leaves the centre out and marks a field without a brief', () => {
    const f = editionFields(cells, {
      current: page({ domain: 'B', headline: '현재' }),
      others: [{ domain: 'A', seen_date: '2026-12-16', headline: '어제 것' }],
    });
    expect(f.map((x) => [x.no, x.cell, x.title, x.date, x.headline])).toEqual([
      ['01', 'A', '가', '2026-12-16', '어제 것'],
      ['02', 'B', '나', '2026-12-17', '현재'],
      ['03', 'C', 'C', null, null],
    ]);
  });

  it('the home brief wins over a summary of the same field', () => {
    const f = editionFields(cells, {
      current: page({ domain: 'A', headline: '새것' }),
      others: [{ domain: 'A', seen_date: '2026-12-01', headline: '옛것' }],
    });
    expect(f[0]).toMatchObject({ date: '2026-12-17', headline: '새것' });
  });
});

describe('lengths and labels', () => {
  it('writes minutes, hours and clock times', () => {
    expect(minutesLabel(40)).toBe('1분');
    expect(minutesLabel(2820)).toBe('47분');
    expect(minutesLabel(3600)).toBe('1시간');
    expect(minutesLabel(24720)).toBe('6시간 52분');
    expect(clock(95)).toBe('1:35');
    expect(clock(3725)).toBe('1:02:05');
    expect(clock(-3)).toBe('0:00');
    expect(shortDate('2026-12-17')).toBe('12.17 목');
    expect(shortDate('nope')).toBe('');
    expect(shortDate(null)).toBe('');
    expect(briefKey('A', '2026-12-17')).toBe('A|2026-12-17');
  });

  it('adds the videos lengths only when every video has one', () => {
    expect(videoSeconds(page())).toBeNull();
    const all = page();
    all.videos[2]!.duration_sec = 300;
    expect(videoSeconds(all)).toBe(2100);
    expect(videoSeconds(page({ videos: [] }))).toBeNull();
  });

  it('reads at a fixed pace, never under a minute', () => {
    expect(readMinutes(page())).toBe(1);
    const long = page({
      core: [{ text: '가'.repeat(READ_CHARS_PER_MIN * 3 + 1), sources: [], para: 1 }],
    });
    expect(readMinutes(long)).toBe(4);
    const spaced = page({
      headline: '',
      core: [{ text: '가 '.repeat(READ_CHARS_PER_MIN).trim(), sources: [], para: 1 }],
    });
    expect(readMinutes(spaced)).toBe(1);
  });
});

describe('evidenceRows', () => {
  it('gives each video its number, share of the longest, cited seconds and sentences', () => {
    const rows = evidenceRows(page());
    expect(rows.map((r) => [r.n, r.videoId, r.durationSec, r.share, r.ticks, r.sentences])).toEqual(
      [
        [1, 'v1', 600, 0.5, [300, 340], 2],
        [2, 'v2', 1200, 1, [], 1],
        [3, 'v3', null, 0, [], 0],
      ]
    );
  });

  it('keeps a second once and in order, and counts a sentence once per video', () => {
    const rows = evidenceRows(
      page({
        core: [
          {
            text: '한 문장이다.',
            sources: [
              { video_id: 'v1', t: 90 },
              { video_id: 'v1', t: 30 },
              { video_id: 'v1', t: 90.4 },
            ],
            para: 1,
          },
        ],
      })
    );
    expect(rows[0]!.ticks).toEqual([30, 90]);
    expect(rows[0]!.sentences).toBe(1);
  });

  it('places a tick on its bar and keeps it inside', () => {
    expect(tickAt(300, 600)).toBe(0.5);
    expect(tickAt(900, 600)).toBe(1);
    expect(tickAt(-5, 600)).toBe(0);
    expect(tickAt(10, 0)).toBe(0);
  });

  it('counts cited places and sourced sentences', () => {
    const rows = evidenceRows(page());
    expect(citedPlaces(rows)).toBe(3);
    expect(sourcedCount(page())).toEqual({ sentences: 3, sourced: 2 });
  });
});

describe('what a brief was made from', () => {
  it('writes the videos, their length only when every video has one, and the reading time', () => {
    expect(factsOf(page())).toEqual({ videos: '영상 3편', read: '1분' });
    const all = page();
    all.videos[2]!.duration_sec = 300;
    expect(factsOf(all)).toEqual({ videos: '영상 3편 · 35분', read: '1분' });
  });

  it('says how many sentences carry a source', () => {
    expect(sourcedLine(page())).toBe('문장 3개 가운데 2개에 영상 출처가 있습니다');
    const all = page();
    all.core[2]!.sources = [{ video_id: 'v3', t: 10 }];
    expect(sourcedLine(all)).toBe('문장 3개 모두 영상 출처가 있습니다');
    expect(sourcedLine(page({ core: [], note: [] }))).toBe('');
  });
});

describe('personaRows', () => {
  const fields = [
    { cell: '기술/개발', title: '기술·개발' },
    { cell: '비즈니스/커리어', title: '비즈니스' },
    { cell: '학습/교육', title: '학습' },
  ];
  it('puts the cells the server offers in the order and under the names of the app', () => {
    expect(personaRows(['학습/교육', '기술/개발', '비즈니스/커리어'], fields)).toEqual([
      { cell: '기술/개발', title: '기술·개발' },
      { cell: '비즈니스/커리어', title: '비즈니스' },
      { cell: '학습/교육', title: '학습' },
    ]);
  });
  it('keeps a cell the app does not know, after the known ones; a field not offered has no row', () => {
    expect(personaRows(['새 분야', '학습/교육'], fields)).toEqual([
      { cell: '학습/교육', title: '학습' },
      { cell: '새 분야', title: '새 분야' },
    ]);
  });
  it('matches a cell given by its short name and sends that name back', () => {
    expect(personaRows(['비즈니스'], fields)).toEqual([{ cell: '비즈니스', title: '비즈니스' }]);
  });
});

describe('personaResultText', () => {
  it('says nothing when it worked or another change is still being stored', () => {
    expect(personaResultText('ok', 5, 'add')).toBe('');
    expect(personaResultText('busy', 5, 'remove')).toBe('');
  });
  it('says why it did not', () => {
    expect(personaResultText('limit', 5, 'add')).toContain('5개까지');
    expect(personaResultText('invalid', 5, 'add')).toContain('이름을 바꿔');
    expect(personaResultText('gone', 5, 'remove')).toBe('이미 지워진 맞춤입니다.');
    expect(personaResultText('failed', 5, 'add')).toContain('만들지 못했습니다');
    expect(personaResultText('failed', 5, 'remove')).toContain('지우지 못했습니다');
  });
});

describe('the read record', () => {
  it('reads a stored record and drops what is not one', () => {
    expect(parseRecord(null)).toEqual(emptyRecord());
    expect(parseRecord('x')).toEqual(emptyRecord());
    expect(
      parseRecord({
        keys: ['A|2026-12-17', 3],
        days: {
          '2026-12-17': { cells: ['A', 1], of: 8 },
          bad: { cells: ['A'], of: 8 },
          '2026-12-16': { cells: 'no', of: 8 },
          '2026-12-15': { cells: [], of: -1 },
        },
      })
    ).toEqual({
      keys: ['A|2026-12-17'],
      days: { '2026-12-17': { cells: ['A'], of: 8 }, '2026-12-15': { cells: [], of: 0 } },
    });
  });

  it('adds a read once and returns the same record when nothing changes', () => {
    const a = withRead(emptyRecord(), '2026-12-18', 'A', '2026-12-17', 8);
    expect(a).toEqual({
      keys: ['A|2026-12-17'],
      days: { '2026-12-18': { cells: ['A'], of: 8 } },
    });
    expect(withRead(a, '2026-12-18', 'A', '2026-12-17', 8)).toBe(a);
    const b = withRead(a, '2026-12-19', 'A', '2026-12-17', 8);
    expect(b.keys).toEqual(['A|2026-12-17']);
    expect(Object.keys(b.days)).toEqual(['2026-12-18', '2026-12-19']);
  });

  it('keeps only the newest days', () => {
    let rec = emptyRecord();
    for (let i = 0; i < READ_DAYS_MAX + 5; i++)
      rec = withRead(rec, shiftDay('2026-01-01', i), 'A', shiftDay('2026-01-01', i), 1);
    expect(Object.keys(rec.days)).toHaveLength(READ_DAYS_MAX);
    expect(Object.keys(rec.days)[0]).toBe(shiftDay('2026-01-01', 5));
  });

  it('draws the week ending today', () => {
    let rec = emptyRecord();
    rec = withRead(rec, '2026-12-18', 'A', '2026-12-17', 2);
    rec = withRead(rec, '2026-12-18', 'B', '2026-12-17', 2);
    rec = withRead(rec, '2026-12-16', 'A', '2026-12-15', 4);
    const week = weekOf(rec, '2026-12-18');
    expect(week.map((d) => d.day)).toEqual([
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(week.map((d) => d.label).join('')).toBe('토일월화수목금');
    expect(week.map((d) => d.share)).toEqual([0, 0, 0, 0, 0.25, 0, 1]);
    expect(week[6]!.today).toBe(true);
    expect(fullDays(week)).toBe(1);
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('nope', 1)).toBe('nope');
  });
});
