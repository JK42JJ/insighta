import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Brief persona in the account sheet (decision 2026-11-30): the section is drawn only when the
 * server offers it; a choice is stored, sent as a persona_change event and reloads the screen.
 */

const fetchPersona = vi.hoisted(() => vi.fn());
const putPersona = vi.hoisted(() => vi.fn());
const usage = vi.hoisted(() => vi.fn());
const postOwn = vi.hoisted(() => vi.fn());
const deleteOwn = vi.hoisted(() => vi.fn());
vi.mock('@/features/morning-cards/api', async (orig) => ({
  ...(await orig<typeof import('@/features/morning-cards/api')>()),
  fetchBriefPersona: fetchPersona,
  putBriefPersona: putPersona,
  postUsageEvent: usage,
  postBriefUserPersona: postOwn,
  deleteBriefUserPersona: deleteOwn,
}));

import {
  BRIEF_PERSONA_COPY,
  briefPersonaOptions,
  useBriefPersona,
  useBriefPersonaState,
  userPersonaSources,
  type BriefPersonaResult,
} from '@/features/morning-feed/brief-persona';
import { MorningCardsApiError } from '@/features/morning-cards/api';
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
  postOwn.mockReset();
  deleteOwn.mockReset();
});

/** GET /persona custom (2026-12-18): two cells, the three base personas, `own` as given. */
const customDto = (own: Array<{ value: string; label: string }> = [], max = 5) => ({
  max,
  label_max: 20,
  cells: ['비즈니스/커리어', '기술/개발'],
  sources: BRIEF_PERSONA_COPY.options.map((o) => ({ ...o })),
  own: own.map((p) => ({ ...p, sources: {} })),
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

describe('adding a persona of their own (2026-12-18)', () => {
  it('no custom from the server: no add card', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true });
    render(<Sheet reload={() => undefined} />);
    await screen.findByTestId('mf-persona');
    expect(screen.queryByTestId('mf-persona-add')).toBeNull();
  });

  it('every reader sees the three base personas and the add card after them', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true, custom: customDto() });
    render(<Sheet reload={() => undefined} />);
    const add = await screen.findByTestId('mf-persona-add');
    expect(add.textContent).toContain(BRIEF_PERSONA_COPY.add.open);
    for (const o of BRIEF_PERSONA_COPY.options) {
      expect(screen.getByTestId('mf-persona-' + o.value)).toBeTruthy();
    }
    expect(screen.queryByTestId('mf-persona-form')).toBeNull();
  });

  it('the form stores the name and the picked cells, reads with the new persona and reloads', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true, custom: customDto() });
    postOwn.mockResolvedValue({
      option: { value: 'u-0123456789', label: '내 조합', description: '회사에서 일하기' },
      own: { value: 'u-0123456789', label: '내 조합', sources: { '기술/개발': 'company' } },
    });
    putPersona.mockResolvedValue({ persona: 'u-0123456789', offered: true });
    const reload = vi.fn();
    render(<Sheet reload={reload} />);
    fireEvent.click(await screen.findByTestId('mf-persona-add'));
    const save = screen.getByTestId('mf-persona-form-save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('mf-persona-form-name'), {
      target: { value: ' 내 조합 ' },
    });
    fireEvent.click(screen.getByTestId('mf-persona-form-기술/개발-company'));
    fireEvent.click(screen.getByTestId('mf-persona-form-비즈니스/커리어-independent'));
    fireEvent.click(screen.getByTestId('mf-persona-form-비즈니스/커리어-general'));
    fireEvent.click(save);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(postOwn).toHaveBeenCalledWith('내 조합', { '기술/개발': 'company' });
    expect(putPersona).toHaveBeenCalledWith('u-0123456789');
    expect(usage).toHaveBeenCalledWith({ kind: 'persona_change', value: 'u-0123456789' });
  });

  it('at the limit there is no add card; an added persona can be removed', async () => {
    const own = [{ value: 'u-0123456789', label: '내 조합' }];
    fetchPersona.mockResolvedValue({
      persona: 'general',
      offered: true,
      options: [
        ...BRIEF_PERSONA_COPY.options,
        { value: 'u-0123456789', label: '내 조합', description: '' },
      ],
      custom: customDto(own, 1),
    });
    deleteOwn.mockResolvedValue(undefined);
    const reload = vi.fn();
    render(<Sheet reload={reload} />);
    await screen.findByTestId('mf-persona-u-0123456789');
    expect(screen.queryByTestId('mf-persona-add')).toBeNull();
    fireEvent.click(screen.getByTestId('mf-persona-remove-u-0123456789'));
    await waitFor(() => expect(screen.queryByTestId('mf-persona-u-0123456789')).toBeNull());
    expect(deleteOwn).toHaveBeenCalledWith('u-0123456789');
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByTestId('mf-persona-add')).toBeTruthy();
  });

  it('the view says how many a reader may add and how many are left', async () => {
    fetchPersona.mockResolvedValue({
      persona: 'general',
      offered: true,
      custom: customDto([{ value: 'u-0123456789', label: 'a' }], 3),
    });
    let view: ReturnType<typeof useBriefPersona>;
    function Probe(): null {
      view = useBriefPersona(() => undefined);
      return null;
    }
    render(<Probe />);
    await waitFor(() => expect(view?.custom).toBeTruthy());
    expect(view!.custom).toMatchObject({ canAdd: true, max: 3, left: 2 });
  });

  it('userPersonaSources leaves the general cells out', () => {
    expect(userPersonaSources({ a: 'general', b: 'company' })).toEqual({ b: 'company' });
  });
});

/*
 * 2026-12-19: an add or a removal that failed said nothing; the screen could not tell the reader.
 * The handlers now answer with how it ended.
 */
describe('brief persona: how an add or a removal ended', () => {
  const view = async () => {
    fetchPersona.mockResolvedValue({
      persona: 'general',
      offered: true,
      custom: customDto([{ value: 'u-00000000aa', label: '하나' }]),
    });
    const hook = renderHook(() => useBriefPersona(() => undefined));
    await waitFor(() => expect(hook.result.current?.custom).toBeTruthy());
    return hook;
  };

  it('a stored persona answers ok; a refusal answers with its reason and frees the sheet', async () => {
    const hook = await view();
    postOwn.mockResolvedValue({
      option: { value: 'u-0123456789', label: '둘', description: '' },
      own: { value: 'u-0123456789', label: '둘', sources: {} },
    });
    putPersona.mockResolvedValue({ persona: 'u-0123456789', offered: true });
    let got: BriefPersonaResult | undefined;
    await act(async () => {
      got = await hook.result.current?.custom?.onAdd('둘', {});
    });
    expect(got).toBe('ok');
  });

  it.each([
    [409, 'limit'],
    [400, 'invalid'],
    [500, 'failed'],
  ] as const)('an add the server answers with %i ends as %s', async (status, result) => {
    const hook = await view();
    postOwn.mockRejectedValue(new MorningCardsApiError('refused', status));
    let got: BriefPersonaResult | undefined;
    await act(async () => {
      got = await hook.result.current?.custom?.onAdd('둘', {});
    });
    expect(got).toBe(result);
    expect(hook.result.current?.busy).toBe(false);
    expect(putPersona).not.toHaveBeenCalled();
  });

  it('a removal that is not the reader’s ends as gone; a network failure as failed', async () => {
    const hook = await view();
    deleteOwn.mockRejectedValueOnce(new MorningCardsApiError('none', 404));
    let got: BriefPersonaResult | undefined;
    await act(async () => {
      got = await hook.result.current?.custom?.onRemove('u-00000000aa');
    });
    expect(got).toBe('gone');
    deleteOwn.mockRejectedValueOnce(new TypeError('offline'));
    await act(async () => {
      got = await hook.result.current?.custom?.onRemove('u-00000000aa');
    });
    expect(got).toBe('failed');
    expect(hook.result.current?.custom?.own).toHaveLength(1);
  });

  it('a second change while one is being stored answers busy and sends nothing', async () => {
    const hook = await view();
    let release: (v: never) => void = () => undefined;
    postOwn.mockReturnValue(new Promise<never>((_, reject) => (release = reject)));
    let first: Promise<BriefPersonaResult> | undefined;
    let second: BriefPersonaResult | undefined;
    await act(async () => {
      first = hook.result.current?.custom?.onAdd('둘', {});
      second = await hook.result.current?.custom?.onAdd('셋', {});
    });
    expect(second).toBe('busy');
    expect(postOwn).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(new Error('x') as never);
      await first;
    });
  });
});

/*
 * A reload that answers with a promise keeps the app (the edition app, 2026-12-19): the personas
 * are read again and the setting takes the next change.
 */
describe('brief persona: a change that keeps the app', () => {
  it('reads the briefs again, then the personas, and is free for the next change', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true });
    let done: () => void = () => undefined;
    const reload = vi.fn(() => new Promise<void>((r) => (done = r)));
    const hook = renderHook(() => useBriefPersona(reload));
    await waitFor(() => expect(hook.result.current?.value).toBe('general'));
    putPersona.mockResolvedValue({ persona: 'company', offered: true });
    fetchPersona.mockResolvedValue({ persona: 'company', offered: true });
    act(() => hook.result.current?.onPick('company'));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    // the briefs are still being read: no other change is taken
    expect(hook.result.current?.busy).toBe(true);
    expect(hook.result.current?.value).toBe('company');
    expect(usage).toHaveBeenCalledWith({ kind: 'persona_change', value: 'company' });
    await act(async () => done());
    await waitFor(() => expect(hook.result.current?.busy).toBe(false));
    expect(fetchPersona).toHaveBeenCalledTimes(2);
    // and the next one goes through
    putPersona.mockResolvedValue({ persona: 'general', offered: true });
    act(() => hook.result.current?.onPick('general'));
    await waitFor(() => expect(putPersona).toHaveBeenCalledTimes(2));
  });

  it('a reload that answers with nothing leaves the setting taken, as before (the page is loaded again)', async () => {
    fetchPersona.mockResolvedValue({ persona: 'general', offered: true });
    const reload = vi.fn();
    const hook = renderHook(() => useBriefPersona(reload));
    await waitFor(() => expect(hook.result.current?.value).toBe('general'));
    putPersona.mockResolvedValue({ persona: 'company', offered: true });
    act(() => hook.result.current?.onPick('company'));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(hook.result.current?.busy).toBe(true);
    expect(fetchPersona).toHaveBeenCalledTimes(1);
  });
});

describe('brief persona: whether the first answer is in', () => {
  it('is not settled while asking and settled after, offered or not', async () => {
    let give: (v: unknown) => void = () => undefined;
    fetchPersona.mockReturnValue(new Promise((r) => (give = r)));
    const hook = renderHook(() => useBriefPersonaState(() => undefined));
    expect(hook.result.current).toEqual({ view: undefined, settled: false });
    await act(async () => give({ persona: 'general', offered: false }));
    await waitFor(() => expect(hook.result.current.settled).toBe(true));
    expect(hook.result.current.view).toBeUndefined();
  });

  it('a failed read settles too', async () => {
    fetchPersona.mockRejectedValue(new Error('offline'));
    const hook = renderHook(() => useBriefPersonaState(() => undefined));
    await waitFor(() => expect(hook.result.current.settled).toBe(true));
  });
});
