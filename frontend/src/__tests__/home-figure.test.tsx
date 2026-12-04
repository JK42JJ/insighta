import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HomeSourceFigure } from '@/features/morning-feed/HomeSourceFigure';
import {
  evidenceCells,
  numberCells,
  numberText,
  sideFade,
  thumbBoxes,
} from '@/features/morning-feed/home-figure-model';
import type { HomeEvidence } from '@/features/morning-feed/home-source-model';

/*
 * The home's number picture (design v9 10a, 2026-12-02): the number of videos the brief was made
 * from, written with one cell per video; the evidence videos are cells that grow into thumbnails.
 */

/** Two solid blocks as "letters": 0..100 x 20..120 and 150..250 x 20..120 (px). */
const blocks = (x: number, y: number): number =>
  y >= 20 && y < 120 && ((x >= 0 && x < 100) || (x >= 150 && x < 250)) ? 255 : 0;

describe('number cells', () => {
  it('writes exactly n cells inside the letters', () => {
    for (const n of [12, 300, 1695]) {
      const nc = numberCells(blocks, 390, 170, n);
      expect(nc.cells).toHaveLength(n);
      for (const [x, y, w, h] of nc.cells) {
        expect(blocks(x + w / 2, y + h / 2)).toBe(255);
        expect(w / h).toBeCloseTo(16 / 9, 0);
      }
    }
  });
  it('none for nothing', () => {
    expect(numberCells(blocks, 390, 170, 0).cells).toEqual([]);
  });
  it('the number is written with a comma', () => {
    expect(numberText(1695)).toBe('1,695');
    expect(numberText(12)).toBe('12');
  });
});

describe('evidence cells', () => {
  const nc = numberCells(blocks, 390, 170, 600);
  it('one distinct cell per video, spread along the number from left to right', () => {
    const ev = evidenceCells(nc, 6);
    expect(new Set(ev).size).toBe(6);
    const xs = ev.map((i) => nc.cells[i]![0]);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // both "letters" carry evidence
    expect(xs.some((x) => x < 100)).toBe(true);
    expect(xs.some((x) => x >= 150)).toBe(true);
  });
  it('never more than the cells there are, none without videos', () => {
    const few = numberCells(blocks, 390, 170, 3);
    expect(evidenceCells(few, 6)).toHaveLength(3);
    expect(evidenceCells(nc, 0)).toEqual([]);
  });
  it('the same brief gives the same places', () => {
    expect(evidenceCells(nc, 4)).toEqual(evidenceCells(nc, 4));
  });
});

describe('thumbnail places (design v9 10a)', () => {
  it('110 x 52 at x = 22 + col * 118, y = 29 + row * 60', () => {
    expect(thumbBoxes(6, 390)).toEqual([
      [22, 29, 110, 52],
      [140, 29, 110, 52],
      [258, 29, 110, 52],
      [22, 89, 110, 52],
      [140, 89, 110, 52],
      [258, 89, 110, 52],
    ]);
  });
  it('a wider screen keeps the design block in the middle; fewer videos fill from the left', () => {
    expect(thumbBoxes(4, 430)).toEqual([
      [42, 29, 110, 52],
      [160, 29, 110, 52],
      [278, 29, 110, 52],
      [42, 89, 110, 52],
    ]);
  });
});

describe('side fade', () => {
  it('clear at the edges, full in the middle', () => {
    expect(sideFade(2, 390)).toBe(0);
    expect(sideFade(195, 390)).toBe(1);
    expect(sideFade(30, 390)).toBeGreaterThan(0);
    expect(sideFade(30, 390)).toBeLessThan(1);
  });
});

const EVIDENCE: HomeEvidence[] = [
  { videoId: 'vidA', title: '첫 근거 영상', channel: '채널 가', t: 95 },
  { videoId: 'vidB', title: '둘째 근거 영상', channel: '채널 나' },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('HomeSourceFigure', () => {
  it('thumbnails carry no words and do not leave the app (James 2026-12-02)', () => {
    render(<HomeSourceFigure briefKey="기술/개발|2026-12-02" seen={1695} evidence={EVIDENCE} />);
    const thumbs = screen.getAllByTestId('mf-home-fig-thumb');
    expect(thumbs).toHaveLength(2);
    for (const t of thumbs) {
      expect(t.tagName).toBe('BUTTON');
      expect(t.hasAttribute('href')).toBe(false);
      expect(t.textContent).toBe('');
      // regression 2026-12-02: the app's press layer ([data-press]) sets position: relative
      expect(t.hasAttribute('data-press')).toBe(false);
    }
  });

  it('the number stands with its thumbnails under it (design 2026-12-03: the row is always there)', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    const canvas = screen.getByTestId('mf-home-fig-canvas');
    expect(screen.getAllByTestId('mf-home-fig-thumb')).toHaveLength(2);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(screen.getByTestId('mf-home-hero').hasAttribute('data-open')).toBe(false);
  });

  it('with the count, the picture is the number and says it', () => {
    render(<HomeSourceFigure briefKey="k" seen={670} evidence={EVIDENCE} />);
    const fig = screen.getByTestId('mf-home-fig');
    const canvas = screen.getByTestId('mf-home-fig-canvas');
    expect(canvas.getAttribute('aria-label')).toBe('670편');
    expect(fig.hasAttribute('data-known')).toBe(true);
  });

  it('without the count nothing is shown: no number and no thumbnails of their own (2026-12-02)', () => {
    render(<HomeSourceFigure briefKey="k" evidence={EVIDENCE} />);
    expect(screen.queryByTestId('mf-home-fig-canvas')).toBeNull();
    expect(screen.queryAllByTestId('mf-home-fig-thumb')).toHaveLength(0);
    expect(screen.getByTestId('mf-home-fig').getAttribute('aria-hidden')).toBe('true');
  });

  it('no room (not laid out yet): nothing is shown', () => {
    render(<HomeSourceFigure briefKey="k" seen={12} evidence={EVIDENCE} />);
    // jsdom lays nothing out: the width is 0 px
    expect(screen.getByTestId('mf-home-fig').getAttribute('aria-hidden')).toBe('true');
  });
});
