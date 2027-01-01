import { afterEach, describe, expect, it } from 'vitest';

import { dropEarly, takeEarlyHome, takeEarlyPage } from '@/features/morning-cards/early-read';

type Early = {
  token: string;
  home: Promise<unknown> | null;
  pages: Record<string, Promise<unknown>>;
};
const set = (e: Early): void => {
  (window as unknown as { __edEarly?: Early }).__edEarly = e;
};

afterEach(() => dropEarly());

describe('early-read', () => {
  it('gives the home asked for early once, to the sign-in it was asked with', async () => {
    set({ token: 't1', home: Promise.resolve({ data: 1 }), pages: {} });
    expect(await takeEarlyHome('other')).toBeNull();
    expect(await takeEarlyHome(undefined)).toBeNull();
    expect(await takeEarlyHome('t1')).toEqual({ data: 1 });
    expect(await takeEarlyHome('t1')).toBeNull();
  });

  it('a failed early read gives nothing, so the caller reads as usual', async () => {
    set({
      token: 't1',
      home: Promise.resolve(null),
      pages: { 'a|d': Promise.reject(new Error('x')) },
    });
    expect(await takeEarlyHome('t1')).toBeNull();
    expect(await takeEarlyPage('t1', 'a', 'd')).toBeNull();
  });

  it('gives each brief once and nothing after the early reads are dropped', async () => {
    set({
      token: 't1',
      home: null,
      pages: { 'a|d': Promise.resolve({ data: 'A' }), 'b|d': Promise.resolve({ data: 'B' }) },
    });
    expect(await takeEarlyPage('t1', 'a', 'd')).toEqual({ data: 'A' });
    expect(await takeEarlyPage('t1', 'a', 'd')).toBeNull();
    expect(await takeEarlyPage('t1', 'c', 'd')).toBeNull();
    dropEarly();
    expect(await takeEarlyPage('t1', 'b', 'd')).toBeNull();
  });

  it('nothing was asked early: nothing is given', async () => {
    expect(await takeEarlyHome('t1')).toBeNull();
    expect(await takeEarlyPage('t1', 'a', 'd')).toBeNull();
  });
});
