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
  it('has the places of the home (design v12 12c): chips, headline lines, the button, the thumbnail, the menu', () => {
    const { container } = render(<WatchBoot fixed="skeleton" />);
    expect(screen.getByTestId('mf-w-boot').getAttribute('data-stage')).toBe('skeleton');
    expect(container.querySelectorAll('.mf-boot-pill')).toHaveLength(4);
    expect(screen.getByTestId('mf-boot-headline').children).toHaveLength(3);
    expect(screen.getByTestId('mf-boot-btn')).toBeTruthy();
    expect(container.querySelector('.mf-boot-thumb')).toBeTruthy();
    expect(screen.getByTestId('mf-boot-nav').children).toHaveLength(3);
    // nothing of the earlier input screen
    expect(container.querySelector('.mf-boot-card')).toBeNull();
  });

  it('shows the logo, not a screen, while it is not known who is there', () => {
    render(<WatchBoot fixed="line" />);
    expect(screen.queryByTestId('mf-boot-headline')).toBeNull();
  });

  it('a pale light passes over the shapes while waiting, and none when motion is reduced', () => {
    // design v9 10c (2026-12-04 version 7): in place of the breathing grey boxes
    const { container } = render(<WatchBoot fixed="skeleton" />);
    expect(container.querySelector('.mf-boot-shimmer')).toBeTruthy();
    expect(container.querySelector('.mf-boot-cap')).toBeTruthy();
    const css = readFileSync('src/features/morning-feed/watch-boot.css', 'utf8');
    expect(css).toMatch(/\.mf-boot-shimmer \{[^}]*animation: mf-boot-shimmer/);
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.mf-boot-shimmer \{\s*display: none/);
  });
});
