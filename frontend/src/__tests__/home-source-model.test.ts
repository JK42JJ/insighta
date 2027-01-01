import { describe, expect, it } from 'vitest';

import type { MorningPage } from '@/features/morning-cards/api';
import {
  buildDisc,
  DISC_DOTS,
  EVIDENCE_MAX,
  evidenceOf,
  hitEvidence,
  projectDot,
  secondLabel,
  seedOf,
  turnToFront,
} from '@/features/morning-feed/home-source-model';

const video = (id: string, role?: 'support' | 'condition' | 'other') => ({
  video_id: id,
  title: '제목 ' + id,
  channel: '채널 ' + id,
  useful_for: '',
  ...(role ? { role } : {}),
});
const page = (videos: MorningPage['videos'], core: MorningPage['core']): MorningPage => ({
  domain: '기술/개발',
  seen_date: '2026-11-26',
  headline: '헤드라인',
  core,
  note: [],
  videos,
});

describe('evidenceOf', () => {
  it('gives every video of the brief in its order, whatever the role, with the first cited second (2026-12-03)', () => {
    const p = page(
      [video('a', 'support'), video('b', 'condition'), video('c', 'support'), video('d', 'other')],
      [
        {
          text: '하나.',
          sources: [
            { video_id: 'c', t: 90 },
            { video_id: 'a', t: 300 },
          ],
          para: 1,
        },
        {
          text: '둘.',
          sources: [
            { video_id: 'a', t: 12 },
            { video_id: 'b', t: 5 },
          ],
          para: 1,
        },
      ]
    );
    expect(evidenceOf(p)).toEqual([
      { videoId: 'a', title: '제목 a', channel: '채널 a', t: 12 },
      { videoId: 'b', title: '제목 b', channel: '채널 b', t: 5 },
      { videoId: 'c', title: '제목 c', channel: '채널 c', t: 90 },
      { videoId: 'd', title: '제목 d', channel: '채널 d' },
    ]);
  });

  it('a support video that no sentence cites has no second', () => {
    const p = page([video('a', 'support')], [{ text: '하나.', sources: [], para: 1 }]);
    expect(evidenceOf(p)).toEqual([{ videoId: 'a', title: '제목 a', channel: '채널 a' }]);
  });

  it('a brief without roles gives the videos its core sentences cite', () => {
    const p = page(
      [video('a'), video('b')],
      [{ text: '하나.', sources: [{ video_id: 'b', t: 40 }] }]
    );
    expect(evidenceOf(p).map((v) => v.videoId)).toEqual(['b']);
  });

  it('never more than the dots the picture has', () => {
    const many = Array.from({ length: 9 }, (_, i) => video('v' + i, 'support'));
    expect(evidenceOf(page(many, []))).toHaveLength(EVIDENCE_MAX);
  });
});

describe('secondLabel', () => {
  it('minutes and hours', () => {
    expect(secondLabel(0)).toBe('0:00');
    expect(secondLabel(95)).toBe('1:35');
    expect(secondLabel(3725.9)).toBe('1:02:05');
  });
});

describe('the disc', () => {
  it('is the same for the same brief and differs between briefs', () => {
    const a = buildDisc(seedOf('기술/개발|2026-11-26'), 5);
    const b = buildDisc(seedOf('기술/개발|2026-11-26'), 5);
    const c = buildDisc(seedOf('재테크/투자|2026-11-26'), 5);
    expect(a).toEqual(b);
    expect(a.dots[0]).not.toEqual(c.dots[0]);
    expect(a.dots).toHaveLength(DISC_DOTS);
  });

  it('has one dark dot per evidence video, at most six, none without evidence', () => {
    expect(buildDisc(1, 4).evidence).toHaveLength(4);
    expect(buildDisc(1, 12).evidence).toHaveLength(EVIDENCE_MAX);
    expect(buildDisc(1, 0).evidence).toHaveLength(0);
  });

  it('a chosen dot is turned to the middle of the far side', () => {
    const view = { cx: 195, cy: 152, scale: 1 };
    const dot = buildDisc(7, 3).evidence[1]!;
    const phi = turnToFront(dot, 0);
    const [x, , near] = projectDot(dot, phi, view);
    const [, , nearBack] = projectDot(dot, phi + Math.PI / dot.w, view);
    expect(Math.abs(x - view.cx)).toBeLessThan(0.001);
    expect(near).toBeLessThan(nearBack);
  });

  it('turns to the front the short way round', () => {
    const dot = { th: 1, w: 0.9 };
    const from = 40;
    expect(Math.abs(turnToFront(dot, from) - from)).toBeLessThanOrEqual(Math.PI / dot.w + 1e-9);
  });
});

describe('hitEvidence', () => {
  const places = [
    [100, 100],
    [130, 100],
  ] as const;
  it('takes the nearest dot within reach and nothing further away', () => {
    expect(hitEvidence(places, 118, 100)).toBe(1);
    expect(hitEvidence(places, 104, 96)).toBe(0);
    expect(hitEvidence(places, 100, 140)).toBeNull();
  });
});
