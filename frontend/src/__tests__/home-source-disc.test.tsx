import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BRIEF_PERSONA_COPY } from '@/features/morning-feed/brief-persona';
import { HomeSourceDisc } from '@/features/morning-feed/HomeSourceDisc';
import type { HomeEvidence } from '@/features/morning-feed/home-source-model';
import { PersonaFigure } from '@/features/morning-feed/PersonaFigure';
import { PersonaSection } from '@/features/morning-feed/watch-r3-screens';

/*
 * The home's source picture (work order WO-2026-12-01-home-source-disc): one choice per evidence
 * video of the brief; a chosen one shows its video and the arrow opens the brief; no room, no
 * picture. The persona rows carry their character.
 */

const EVIDENCE: HomeEvidence[] = [
  { videoId: 'vidA', title: '첫 근거 영상', channel: '채널 가', t: 95 },
  { videoId: 'vidB', title: '둘째 근거 영상', channel: '채널 나' },
];

/** The box the picture measures: jsdom lays nothing out. */
function boxHeight(h: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const tall = this.classList.contains('mf-home-disc') ? h : 0;
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 390,
      bottom: tall,
      width: 390,
      height: tall,
      toJSON: () => ({}),
    };
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('HomeSourceDisc', () => {
  it('shows a chosen evidence video and opens the brief from its arrow', () => {
    boxHeight(240);
    const onOpen = vi.fn();
    render(<HomeSourceDisc briefKey="기술/개발|2026-11-26" evidence={EVIDENCE} onOpen={onOpen} />);
    expect(screen.getByTestId('mf-home-disc-canvas')).toBeTruthy();
    expect(screen.queryByTestId('mf-home-evidence')).toBeNull();
    const picks = screen.getAllByTestId('mf-home-evidence-pick');
    expect(picks).toHaveLength(2);

    fireEvent.click(picks[0]!);
    expect(screen.getByTestId('mf-home-evidence-title').textContent).toBe('첫 근거 영상');
    expect(screen.getByTestId('mf-home-evidence').textContent).toContain('채널 가 · 1:35');
    fireEvent.click(screen.getByTestId('mf-home-evidence-go'));
    expect(onOpen).toHaveBeenCalledWith('vidA');

    // a video cited without a second: the channel only
    fireEvent.click(picks[1]!);
    expect(screen.getByTestId('mf-home-evidence').textContent).toContain('채널 나');
    expect(screen.getByTestId('mf-home-evidence').textContent).not.toContain('·');

    // the same one again: nothing chosen
    fireEvent.click(picks[1]!);
    expect(screen.queryByTestId('mf-home-evidence')).toBeNull();
  });

  it('a touch anywhere else on the home puts the shown video away', () => {
    boxHeight(240);
    render(
      <HomeSourceDisc
        briefKey="기술/개발|2026-11-26"
        evidence={EVIDENCE}
        onOpen={() => undefined}
      />
    );
    expect(screen.queryByTestId('mf-home-evidence-away')).toBeNull();
    fireEvent.click(screen.getAllByTestId('mf-home-evidence-pick')[0]!);
    expect(screen.getByTestId('mf-home-evidence')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mf-home-evidence-away'));
    expect(screen.queryByTestId('mf-home-evidence')).toBeNull();
    expect(screen.queryByTestId('mf-home-evidence-away')).toBeNull();
  });

  it('another brief starts with nothing chosen', () => {
    boxHeight(240);
    const { rerender } = render(
      <HomeSourceDisc
        briefKey="기술/개발|2026-11-26"
        evidence={EVIDENCE}
        onOpen={() => undefined}
      />
    );
    fireEvent.click(screen.getAllByTestId('mf-home-evidence-pick')[0]!);
    expect(screen.getByTestId('mf-home-evidence')).toBeTruthy();
    rerender(
      <HomeSourceDisc
        briefKey="재테크/투자|2026-11-26"
        evidence={EVIDENCE}
        onOpen={() => undefined}
      />
    );
    expect(screen.queryByTestId('mf-home-evidence')).toBeNull();
  });

  it('draws nothing where there is no room for it', () => {
    boxHeight(90);
    render(
      <HomeSourceDisc
        briefKey="기술/개발|2026-11-26"
        evidence={EVIDENCE}
        onOpen={() => undefined}
      />
    );
    expect(screen.getByTestId('mf-home-disc')).toBeTruthy();
    expect(screen.queryByTestId('mf-home-disc-canvas')).toBeNull();
    expect(screen.queryAllByTestId('mf-home-evidence-pick')).toHaveLength(0);
  });
});

describe('persona characters', () => {
  it('every persona row has its own character', () => {
    render(
      <PersonaSection
        persona={{
          value: 'general',
          options: BRIEF_PERSONA_COPY.options,
          busy: false,
          onPick: () => undefined,
        }}
      />
    );
    const figs = screen.getAllByTestId('mf-persona-fig');
    expect(figs.map((f) => f.getAttribute('data-persona'))).toEqual([
      'general',
      'independent',
      'company',
    ]);
  });

  it('a persona id without a drawing gets the general figure (2026-12-18, the list is data)', () => {
    const general = render(<PersonaFigure persona="general" />);
    const generalSvg = general.container.querySelector('svg')!.innerHTML;
    general.unmount();
    const { container } = render(<PersonaFigure persona="parent" />);
    const fig = screen.getByTestId('mf-persona-fig');
    expect(fig.getAttribute('data-persona')).toBe('parent');
    expect(container.querySelector('svg')!.innerHTML).toBe(generalSvg);
  });
});
