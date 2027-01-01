import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { YtThumb } from '@/features/morning-feed/YtThumb';
import {
  bestKnownThumb,
  forgetThumbs,
  knownThumb,
  loadThumb,
  thumbTier,
  thumbUrl,
  videoIdOfThumb,
} from '@/features/morning-feed/thumb-load';

const ID = 'abcdefghijk';

interface Fake {
  src: string;
  naturalWidth: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  fetchPriority?: string;
}
function fakes(): { made: Fake[]; make: () => Fake } {
  const made: Fake[] = [];
  return {
    made,
    make: () => {
      const f: Fake = { src: '', naturalWidth: 0, onload: null, onerror: null };
      made.push(f);
      return f;
    },
  };
}

beforeEach(() => forgetThumbs());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('thumbTier: the smallest still that fills the frame', () => {
  it('picks by CSS width x pixel ratio', () => {
    expect(thumbTier(100, 3, false)).toBe('mqdefault');
    expect(thumbTier(150, 3, false)).toBe('hqdefault');
    expect(thumbTier(200, 3, false)).toBe('sddefault');
    expect(thumbTier(346, 3, false)).toBe('maxresdefault');
    expect(thumbTier(390, 2, false)).toBe('maxresdefault');
    expect(thumbTier(300, 1, false)).toBe('mqdefault');
  });
  it('caps the pixel ratio at 3 and a data-saving connection at hqdefault', () => {
    expect(thumbTier(150, 4, false)).toBe('hqdefault');
    expect(thumbTier(390, 3, true)).toBe('hqdefault');
    expect(thumbTier(100, 3, true)).toBe('mqdefault');
  });
  it('reads the video of a still address', () => {
    expect(videoIdOfThumb(thumbUrl(ID, 'hqdefault'))).toBe(ID);
    expect(videoIdOfThumb('https://example.com/a.jpg')).toBeUndefined();
  });
});

describe('loadThumb: off screen, the next size down when one is missing', () => {
  it('gives the wanted still once it loaded and remembers it', () => {
    const { made, make } = fakes();
    const done = vi.fn();
    loadThumb(ID, 'maxresdefault', done, { first: true, make });
    expect(made[0]!.src).toBe(thumbUrl(ID, 'maxresdefault'));
    expect(made[0]!.fetchPriority).toBe('high');
    expect(done).not.toHaveBeenCalled();
    made[0]!.naturalWidth = 1280;
    made[0]!.onload!();
    expect(done).toHaveBeenCalledWith(thumbUrl(ID, 'maxresdefault'));
    expect(knownThumb(ID, 'maxresdefault')).toBe(thumbUrl(ID, 'maxresdefault'));
    expect(knownThumb(ID, 'hqdefault')).toBe(thumbUrl(ID, 'maxresdefault'));
  });
  it("steps down past YouTube's 120 px placeholder and an error", () => {
    const { made, make } = fakes();
    const done = vi.fn();
    loadThumb(ID, 'maxresdefault', done, { make });
    expect(made[0]!.fetchPriority).toBe('low');
    made[0]!.naturalWidth = 120;
    made[0]!.onload!();
    expect(made[1]!.src).toBe(thumbUrl(ID, 'sddefault'));
    made[1]!.onerror!();
    made[2]!.naturalWidth = 480;
    made[2]!.onload!();
    expect(done).toHaveBeenCalledWith(thumbUrl(ID, 'hqdefault'));
  });
  it('nothing over the small still: null, remembered so it is not tried again', () => {
    const { made, make } = fakes();
    const done = vi.fn();
    loadThumb(ID, 'hqdefault', done, { make });
    made[0]!.onerror!();
    expect(done).toHaveBeenCalledWith(null);
    expect(knownThumb(ID, 'hqdefault')).toBeNull();
    // a larger size was not tried yet
    expect(knownThumb(ID, 'maxresdefault')).toBeUndefined();
    expect(bestKnownThumb(ID)).toBeUndefined();
  });
  it('a cancelled load reports nothing', () => {
    const { made, make } = fakes();
    const done = vi.fn();
    const cancel = loadThumb(ID, 'maxresdefault', done, { make });
    cancel();
    made[0]!.naturalWidth = 1280;
    made[0]!.onload!();
    expect(done).not.toHaveBeenCalled();
  });
});

describe('YtThumb', () => {
  function stubImage(): Fake[] {
    const made: Fake[] = [];
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        naturalWidth = 0;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() {
          made.push(this);
        }
      }
    );
    vi.stubGlobal('devicePixelRatio', 3);
    return made;
  }
  it('shows the small still at once and the sharp one after it loaded', () => {
    const made = stubImage();
    const { container } = render(<YtThumb videoId={ID} first />);
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.src).toBe(thumbUrl(ID, 'mqdefault'));
    expect(made).toHaveLength(1);
    act(() => {
      made[0]!.naturalWidth = 1280;
      made[0]!.onload!();
    });
    expect(img.src).toBe(thumbUrl(ID, 'maxresdefault'));
  });
  it('a frame that is not near loads nothing until it is', () => {
    const made = stubImage();
    const { rerender } = render(<YtThumb videoId={ID} near={false} />);
    expect(made).toHaveLength(0);
    rerender(<YtThumb videoId={ID} near />);
    expect(made).toHaveLength(1);
  });
  it('a video resolved before shows its sharp still at once (regression 2026-12-11: no reload)', () => {
    const made = stubImage();
    const first = render(<YtThumb videoId={ID} first />);
    act(() => {
      made[0]!.naturalWidth = 1280;
      made[0]!.onload!();
    });
    first.unmount();
    const { container } = render(<YtThumb videoId={ID} first />);
    expect((container.querySelector('img') as HTMLImageElement).src).toBe(
      thumbUrl(ID, 'maxresdefault')
    );
    expect(made).toHaveLength(1);
  });
  it('starts from a given still address (the feed card)', () => {
    stubImage();
    const { container } = render(<YtThumb src={thumbUrl(ID, 'hqdefault')} near={false} />);
    expect((container.querySelector('img') as HTMLImageElement).src).toBe(
      thumbUrl(ID, 'hqdefault')
    );
  });
});
