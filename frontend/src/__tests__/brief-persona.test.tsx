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

import {
  BRIEF_PERSONA_COPY,
  briefPersonaOptions,
  useBriefPersona,
} from '@/features/morning-feed/brief-persona';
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

  // 2026-12-18: the options are the server's data; this is the case of a server that sends none
  it('offered, no options from the server: the three built-in buttons, the current one pressed', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true });
    render(<Sheet reload={() => undefined} />);
    const section = await screen.findByTestId('mf-persona');
    expect(section.textContent).toContain(BRIEF_PERSONA_COPY.title);
    expect(section.textContent).toContain(BRIEF_PERSONA_COPY.note);
    expect(BRIEF_PERSONA_COPY.note).toBe('8개 분야 전체에 적용됩니다.');
    const buttons = section.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    for (const o of BRIEF_PERSONA_COPY.options) {
      const b = screen.getByTestId('mf-persona-' + o.value);
      expect(b.tagName).toBe('BUTTON');
      expect(b.textContent).toBe(o.label + o.description);
      expect(b.getAttribute('aria-pressed')).toBe(o.value === 'general' ? 'true' : 'false');
    }
  });

  it('offered with options: the buttons are the server list, in its order, with its words', async () => {
    const options = [
      { value: 'general', label: '일반', description: '기본 8개 분야' },
      { value: 'company', label: '직장인', description: '서버가 준 설명' },
      { value: 'parent', label: '아이 키우기', description: '' },
    ];
    fetchPersona.mockResolvedValue({ persona: 'parent', offered: true, options });
    putPersona.mockResolvedValue({ persona: 'company', offered: true });
    render(<Sheet reload={() => undefined} />);
    const section = await screen.findByTestId('mf-persona');
    const buttons = [...section.querySelectorAll('button')];
    expect(buttons.map((b) => b.getAttribute('data-testid'))).toEqual([
      'mf-persona-general',
      'mf-persona-company',
      'mf-persona-parent',
    ]);
    expect(buttons.map((b) => b.textContent)).toEqual([
      '일반기본 8개 분야',
      '직장인서버가 준 설명',
      '아이 키우기',
    ]);
    expect(screen.queryByTestId('mf-persona-independent')).toBeNull();
    expect(screen.getByTestId('mf-persona-parent').getAttribute('aria-pressed')).toBe('true');
    // the list stays after a store whose answer carries no options
    await act(async () => {
      fireEvent.click(screen.getByTestId('mf-persona-company'));
    });
    expect(putPersona).toHaveBeenCalledWith('company');
    await waitFor(() =>
      expect(screen.getByTestId('mf-persona-company').getAttribute('aria-pressed')).toBe('true')
    );
    expect(screen.getByTestId('mf-persona-parent')).toBeTruthy();
  });

  it('briefPersonaOptions: the server list when it has one, else the built-in three', () => {
    const one = [{ value: 'general', label: 'g', description: '' }];
    expect(briefPersonaOptions(one)).toBe(one);
    for (const none of [undefined, null, []]) {
      expect(briefPersonaOptions(none)).toBe(BRIEF_PERSONA_COPY.options);
    }
    expect(BRIEF_PERSONA_COPY.options.map((o) => o.value)).toEqual([
      'general',
      'independent',
      'company',
    ]);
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
