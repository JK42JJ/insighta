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
  headMark,
  isRead,
  LINE_SPANS,
  lineId,
  linesIn,
  linesText,
  minutesLabel,
  parseLines,
  personaArrived,
  personaLook,
  PERSONA_HUES,
  PERSONA_MOUTHS,
  PERSONA_PROPS,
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
  tintOf,
  videoSeconds,
  weekOf,
  withLine,
  withoutLine,
  withRead,
  type LineSpan,
  type SavedLine,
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
    expect(personaResultText('limit', 5, 'add')).toContain('5명까지');
    expect(personaResultText('invalid', 5, 'add')).toContain('이름을 바꿔');
    expect(personaResultText('gone', 5, 'remove')).toBe('이미 지워졌습니다.');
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

describe('a brief read under one persona and another brief of the same field', () => {
  it('keeps the start of the headline that was read and tells another headline apart', () => {
    const rec = withRead(
      emptyRecord(),
      '2026-12-18',
      '기술/개발',
      '2026-12-17',
      8,
      '기술 헤드라인 하나'
    );
    expect(rec.heads).toEqual({ '기술/개발|2026-12-17': headMark('기술 헤드라인 하나') });
    expect(isRead(rec, '기술/개발', '2026-12-17', '기술 헤드라인 하나')).toBe(true);
    expect(isRead(rec, '기술/개발', '2026-12-17', '회사 관점의 다른 헤드라인')).toBe(false);
    expect(isRead(rec, '건강/피트니스', '2026-12-17', '기술 헤드라인 하나')).toBe(false);
    // the other brief read too: that one is the read one now
    const again = withRead(
      rec,
      '2026-12-18',
      '기술/개발',
      '2026-12-17',
      8,
      '회사 관점의 다른 헤드라인'
    );
    expect(again).not.toBe(rec);
    expect(again.keys).toEqual(rec.keys);
    expect(isRead(again, '기술/개발', '2026-12-17', '회사 관점의 다른 헤드라인')).toBe(true);
    // nothing changes when the same brief is read again
    expect(
      withRead(again, '2026-12-18', '기술/개발', '2026-12-17', 8, '회사 관점의 다른 헤드라인')
    ).toBe(again);
  });

  it('a record from before headlines were kept counts as read, and stored marks are read back', () => {
    const old = parseRecord({ keys: ['a|2026-12-17'], days: {} });
    expect(old.heads).toBeUndefined();
    expect(isRead(old, 'a', '2026-12-17', '무엇이든')).toBe(true);
    const kept = parseRecord({
      keys: ['a|2026-12-17'],
      days: {},
      heads: { 'a|2026-12-17': '가나다', 'gone|2026-12-01': '라', 'a|x': 3 },
    });
    expect(kept.heads).toEqual({ 'a|2026-12-17': '가나다' });
  });

  it('says whose briefs are on the screen after a change', () => {
    expect(personaArrived('직장인')).toBe('‘직장인’의 눈으로 읽습니다');
    expect(personaArrived('')).toBe('');
  });
});

describe('kept sentences', () => {
  const line = (over: Partial<SavedLine> = {}): SavedLine => ({
    id: lineId('기술/개발', '2026-12-17', '첫 문장이다.'),
    cell: '기술/개발',
    title: '기술·개발',
    date: '2026-12-17',
    headline: '기술 헤드라인',
    text: '첫 문장이다.',
    videoId: 'v1',
    t: 95,
    day: '2026-12-18',
    ...over,
  });

  it('names a sentence by its brief and its own words', () => {
    expect(lineId('a', '2026-12-17', '같은 말')).toBe(lineId('a', '2026-12-17', '같은 말'));
    expect(lineId('a', '2026-12-17', '같은 말')).not.toBe(lineId('a', '2026-12-17', '다른 말'));
    expect(lineId('a', '2026-12-17', '같은 말')).not.toBe(lineId('b', '2026-12-17', '같은 말'));
  });

  it('adds a sentence once, newest first, and lets one go', () => {
    const one = withLine([], line());
    expect(withLine(one, line())).toBe(one);
    const two = withLine(one, line({ id: 'x', text: '둘째' }));
    expect(two.map((l) => l.text)).toEqual(['둘째', '첫 문장이다.']);
    expect(withoutLine(two, 'x').map((l) => l.text)).toEqual(['첫 문장이다.']);
    expect(withoutLine(two, 'none')).toBe(two);
  });

  it('reads stored sentences and drops what is not one', () => {
    expect(parseLines('no')).toEqual([]);
    expect(parseLines([line(), { id: 'broken' }, null, { ...line(), videoId: 7, t: -3 }])).toEqual([
      line(),
      line({ videoId: null, t: 0 }),
    ]);
  });

  it('gathers by the day they were kept: today, seven days, thirty days, all', () => {
    const all = [
      line({ id: '1', day: '2026-12-18' }),
      line({ id: '2', day: '2026-12-12' }),
      line({ id: '3', day: '2026-12-11' }),
      line({ id: '4', day: '2026-11-19' }),
      line({ id: '5', day: '2026-11-18' }),
    ];
    const ids = (span: LineSpan): string =>
      linesIn(all, '2026-12-18', span)
        .map((l) => l.id)
        .join('');
    expect(ids('day')).toBe('1');
    expect(ids('week')).toBe('12');
    expect(ids('month')).toBe('1234');
    expect(ids('all')).toBe('12345');
    expect(LINE_SPANS.map((s) => s.label)).toEqual(['오늘', '7일', '30일', '전체']);
  });

  it('writes them out as text under each headline, with the place in the video', () => {
    expect(
      linesText([
        line(),
        line({ id: 'b', text: '둘째 문장이다.', videoId: null }),
        line({
          id: 'c',
          cell: '건강/피트니스',
          title: '건강',
          headline: '건강 헤드라인',
          text: '셋째.',
          t: 0,
        }),
      ])
    ).toBe(
      '[12.17 목 · 기술·개발] 기술 헤드라인\n- 첫 문장이다. (https://youtu.be/v1?t=95)\n- 둘째 문장이다.\n\n' +
        '[12.17 목 · 건강] 건강 헤드라인\n- 셋째. (https://youtu.be/v1)'
    );
    expect(linesText([])).toBe('');
  });
});

describe("a field's colour", () => {
  it('names the colour of the field by its number', () => {
    expect(tintOf('03')).toEqual({ '--ed-tint': 'var(--ed-f3)' });
  });
});

describe('a persona as a person', () => {
  it('the personas every server has keep the face drawn for them', () => {
    expect(personaLook('general')).toMatchObject({ hue: 1, prop: 'none', mouth: 'smile' });
    expect(personaLook('independent', '창업가')).toMatchObject({ hue: 2, prop: 'cap' });
    expect(personaLook('company', '직장인')).toMatchObject({ hue: 3, prop: 'glasses' });
  });

  it('any other persona gets a face from its name and id, the same every time', () => {
    const a = personaLook('agentic', 'AI 개발자');
    expect(a).toEqual(personaLook('agentic', 'AI 개발자'));
    // a word of the name says what it wears
    expect(a.prop).toBe('headset');
    expect(personaLook('u-0123456789', '수험생').prop).toBe('headband');
    expect(personaLook('u-aaaaaaaaaa', '여행가').prop).toBe('sunhat');
    expect(personaLook('u-bbbbbbbbbb', '작가').prop).toBe('beret');
    expect(personaLook('u-cccccccccc', '취준생').prop).toBe('cap');
    // and its colour is not one of the three known personas'
    for (const id of ['agentic', 'u-0123456789', 'x', 'traveler', 'u-ffffffffff']) {
      const look = personaLook(id, '이름');
      expect(look.hue).toBeGreaterThanOrEqual(4);
      expect(look.hue).toBeLessThanOrEqual(PERSONA_HUES);
      expect(PERSONA_PROPS).toContain(look.prop);
      expect(look.prop).not.toBe('none');
      expect(PERSONA_MOUTHS).toContain(look.mouth);
      expect(Math.abs(look.gaze[0])).toBeLessThanOrEqual(1);
    }
  });
});
