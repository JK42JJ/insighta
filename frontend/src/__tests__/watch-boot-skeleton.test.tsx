import { readFileSync } from 'node:fs';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { WatchBoot } from '@/features/morning-feed/WatchBoot';

/*
 * The skeleton shown while the home is on its way (bug 2026-12-01: it was the earlier input
 * screen's, so the headline had no placeholder): the home's own places.
 */

afterEach(cleanup);

describe('WatchBoot skeleton', () => {
  it('has the places of the home: headline lines, the button and the chips', () => {
    const { container } = render(<WatchBoot fixed="skeleton" />);
    expect(screen.getByTestId('mf-w-boot').getAttribute('data-stage')).toBe('skeleton');
    expect(screen.getByTestId('mf-boot-headline').children).toHaveLength(3);
    expect(screen.getByTestId('mf-boot-btn')).toBeTruthy();
    expect(container.querySelectorAll('.mf-boot-chip')).toHaveLength(8);
    // nothing of the earlier input screen
    expect(container.querySelector('.mf-boot-card')).toBeNull();
  });

  it('shows the logo, not a screen, while it is not known who is there', () => {
    render(<WatchBoot fixed="line" />);
    expect(screen.queryByTestId('mf-boot-headline')).toBeNull();
  });

  it('the placeholders move while waiting, and stay still when motion is reduced', () => {
    // bug 2026-12-02: the home-shaped skeleton was plain grey boxes with no motion
    const css = readFileSync('src/features/morning-feed/watch-boot.css', 'utf8');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    for (const cls of ['av', 'date', 'field', 'h', 'btn', 'chip']) {
      const rule = new RegExp('\\.mf-boot-' + cls + '[,\\s][^}]*animation: mf-boot-breathe');
      expect(css).toMatch(rule);
      expect(reduced).toMatch(new RegExp('\\.mf-boot-' + cls + '[,\\s]'));
    }
    expect(reduced).toMatch(/animation: none/);
  });
});
