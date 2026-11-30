import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Brief persona in the account sheet (decision 2026-11-30): the section is drawn only when the
 * server offers it; a choice is stored, sent as a persona_change event and reloads the screen.
 */

const fetchPersona = vi.hoisted(() => vi.fn());
const putPersona = vi.hoisted(() => vi.fn());
const usage = vi.hoisted(() => vi.fn());
vi.mock('@/features/morning-cards/api', async (orig) => ({
  ...(await orig<typeof import('@/features/morning-cards/api')>()),
  fetchBriefPersona: fetchPersona,
  putBriefPersona: putPersona,
  postUsageEvent: usage,
}));

import { BRIEF_PERSONA_COPY, useBriefPersona } from '@/features/morning-feed/brief-persona';
import { AccountSheet } from '@/features/morning-feed/watch-r3-screens';

const ACCOUNT = { name: '참여자', email: 'p@example.com', onLogout: () => undefined };

function Sheet({ reload }: { reload: () => void }): JSX.Element {
  const persona = useBriefPersona(reload);
  return (
    <AccountSheet
      account={{ ...ACCOUNT, persona }}
      where={{ screen: 'home' }}
      onClose={() => undefined}
    />
  );
}

beforeEach(() => {
  fetchPersona.mockReset();
  putPersona.mockReset();
  usage.mockReset().mockResolvedValue(undefined);
});

describe('brief persona section', () => {
  it('is not drawn when the setting is not offered', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: false });
    render(<Sheet reload={() => undefined} />);
    await waitFor(() => expect(fetchPersona).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByTestId('mf-persona')).toBeNull();
    expect(screen.getByTestId('mf-w3-logout')).toBeTruthy();
  });

  it('is not drawn when the setting cannot be read', async () => {
    fetchPersona.mockRejectedValue(new Error('500'));
    render(<Sheet reload={() => undefined} />);
    await waitFor(() => expect(fetchPersona).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByTestId('mf-persona')).toBeNull();
  });

  it('offered: three buttons with their copy, the current one pressed', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true });
    render(<Sheet reload={() => undefined} />);
    const section = await screen.findByTestId('mf-persona');
    expect(section.textContent).toContain(BRIEF_PERSONA_COPY.title);
    expect(section.textContent).toContain(BRIEF_PERSONA_COPY.note);
    const buttons = section.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    for (const o of BRIEF_PERSONA_COPY.options) {
      const b = screen.getByTestId('mf-persona-' + o.value);
      expect(b.tagName).toBe('BUTTON');
      expect(b.textContent).toBe(o.label + o.description);
      expect(b.getAttribute('aria-pressed')).toBe(o.value === 'general' ? 'true' : 'false');
    }
  });

  it('a choice is stored, sent as persona_change and reloads; the current one does nothing', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true });
    putPersona.mockResolvedValue({ persona: 'company', offered: true });
    const reload = vi.fn();
    render(<Sheet reload={reload} />);
    await screen.findByTestId('mf-persona');
    fireEvent.click(screen.getByTestId('mf-persona-general'));
    expect(putPersona).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByTestId('mf-persona-company'));
    });
    expect(putPersona).toHaveBeenCalledWith('company');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(usage).toHaveBeenCalledWith({ kind: 'persona_change', value: 'company' });
  });

  it('a failed store leaves the choice as it was and the buttons usable again', async () => {
    fetchPersona.mockResolvedValue({ persona: 'independent', offered: true });
    putPersona.mockRejectedValue(new Error('500'));
    const reload = vi.fn();
    render(<Sheet reload={reload} />);
    await screen.findByTestId('mf-persona');
    await act(async () => {
      fireEvent.click(screen.getByTestId('mf-persona-general'));
    });
    await waitFor(() =>
      expect((screen.getByTestId('mf-persona-company') as HTMLButtonElement).disabled).toBe(false)
    );
    expect(screen.getByTestId('mf-persona-independent').getAttribute('aria-pressed')).toBe('true');
    expect(usage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
