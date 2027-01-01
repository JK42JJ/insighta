import { describe, expect, it, vi } from 'vitest';

import { CAPTIONS_OFF_VARS, takeCaptionsOff } from '@/features/morning-feed/youtube-iframe-api';

/* Captions off by default in every player of the app (James 2026-12-02). */

describe('captions off by default', () => {
  it('asks the player for no captions', () => {
    expect(CAPTIONS_OFF_VARS).toEqual({ cc_load_policy: 0 });
  });
  it('takes the caption modules off a playing video, and never throws', () => {
    const unloadModule = vi.fn();
    takeCaptionsOff({ unloadModule });
    expect(unloadModule.mock.calls).toEqual([['captions'], ['cc']]);
    expect(() => takeCaptionsOff(null)).not.toThrow();
    expect(() => takeCaptionsOff({})).not.toThrow();
    expect(() =>
      takeCaptionsOff({
        unloadModule: () => {
          throw new Error('gone');
        },
      })
    ).not.toThrow();
  });
});
