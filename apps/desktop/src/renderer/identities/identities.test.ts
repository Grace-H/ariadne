import { DEFAULT_LIMITS } from '@ariadne/contracts';
// @vitest-environment happy-dom
import type {
  ConnectionStatus,
  HostEvent,
  IdentitySetup,
  Project,
} from '@ariadne/contracts';
import { NO_GIT } from '@ariadne/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkConnections,
  resetConnectionChecks,
} from '../connection-checks.ts';
import {
  resetConnectionNames,
  useConnectionNames,
} from '../connection-names.ts';
import {
  AGENT_PROFILE_ID,
  type BrowserProfiles,
} from '../../browser-tabs/profiles.ts';
import type { Picker } from '../picker/picker.ts';
import type { SettingsContext } from '../settings/settings-section.ts';
import {
  connectionChoices,
  deleteWords,
  identitiesSection,
} from './identities-section.ts';
import {
  connectionIn,
  hasIdentities,
  identityOf,
  resetIdentities,
  useIdentitySetup,
} from './identity-setup.ts';
import { browserChoices, browserPick } from './identity-browser.ts';
import { moveTool } from './identity-limits.ts';
import {
  createIdentitySuggestions,
  shownSuggestion,
} from './identity-suggestions.ts';
import {
  identityChoices,
  projectIdentityField,
} from './project-identity-field.ts';

const PERSONAL = '00000000-0000-4000-8000-0000000000a1';
const WORK = '00000000-0000-4000-8000-0000000000a2';
const OWN = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  copilot: 'copilot',
} as const;
const SETUP: IdentitySetup = {
  defaultId: PERSONAL,
  identities: [
    {
      id: PERSONAL,
      name: 'Personal',
      connections: OWN,
      git: NO_GIT,
      browserProfile: null,
      limits: DEFAULT_LIMITS,
    },
    {
      id: WORK,
      name: 'Work',
      connections: { ...OWN, claude: 'claude-0a1b2c3d' },
      git: NO_GIT,
      browserProfile: 'p-work',
      limits: DEFAULT_LIMITS,
    },
  ],
};
const WORK_CLAUDE = {
  id: 'claude-0a1b2c3d' as const,
  harness: 'claude' as const,
  name: 'Claude at work',
  folder: '/w',
  own: true,
};

const PROFILES: BrowserProfiles = {
  version: 1,
  profiles: [
    { id: 'personal', name: 'Personal' },
    { id: 'p-work', name: 'Work' },
  ],
  agentProfile: AGENT_PROFILE_ID,
  siteRules: [],
};

const project = (fields: Partial<Project>): Project =>
  ({ id: 'p1', name: 'Day job', identityId: null, ...fields }) as Project;

afterEach(() => {
  resetIdentities();
  resetConnectionChecks();
  resetConnectionNames();
  document.body.innerHTML = '';
});

describe('who a project works as', () => {
  it('is its own identity, or the default for none or a deleted one', () => {
    expect(identityOf(project({}))).toBeUndefined();
    useIdentitySetup(SETUP);
    expect(identityOf(project({ identityId: WORK }))?.name).toBe('Work');
    expect(identityOf(project({}))?.name).toBe('Personal');
    expect(identityOf(null)?.name).toBe('Personal');
    expect(identityOf(project({ identityId: 'gone' }))?.name).toBe('Personal');
    expect(connectionIn(project({ identityId: WORK }), 'claude')).toBe(
      'claude-0a1b2c3d',
    );
    // The default Copilot connection stays in place until changed.
    expect(connectionIn(project({ identityId: WORK }), 'copilot')).toBe(
      'copilot',
    );
  });

  it('shows a choice only once there is more than one identity', () => {
    useIdentitySetup({ ...SETUP, identities: SETUP.identities.slice(0, 1) });
    expect(hasIdentities()).toBe(false);
    useIdentitySetup(SETUP);
    expect(hasIdentities()).toBe(true);
  });
});

describe('the project’s Identity field', () => {
  it('offers the default by the name it stands for, then each identity', () => {
    expect(identityChoices(SETUP)).toEqual([
      { value: '', text: 'Default (Personal)' },
      { value: PERSONAL, text: 'Personal' },
      { value: WORK, text: 'Work' },
    ]);
  });

  it('saves a pick, and shows the stored one again when saving fails', async () => {
    useIdentitySetup(SETUP);
    const saved: (string | null)[] = [];
    let fail = false;
    const field = projectIdentityField(project({}), (id) => {
      saved.push(id);
      return fail ? Promise.reject(new Error('no')) : Promise.resolve();
    });
    document.body.append(field);
    const picker = field;
    expect(picker.value).toBe('');
    picker.value = WORK;
    picker.dispatchEvent(new Event('change'));
    fail = true;
    picker.value = PERSONAL;
    picker.dispatchEvent(new Event('change'));
    await Promise.resolve();
    await Promise.resolve();
    expect(saved).toEqual([WORK, PERSONAL]);
    expect(picker.value).toBe('');
  });
});

describe('Settings › Identities', () => {
  it('offers each tool’s own connection, then those added for it', () => {
    useConnectionNames({}, [WORK_CLAUDE]);
    expect(connectionChoices('claude')).toEqual([
      { value: 'claude', text: 'Claude Code' },
      { value: 'claude-0a1b2c3d', text: 'Claude at work' },
    ]);
    expect(connectionChoices('codex')).toEqual([
      { value: 'codex', text: 'Codex' },
    ]);
  });

  it('says which projects move to the default before deleting', () => {
    const work = SETUP.identities[1]!;
    expect(deleteWords(work, SETUP, [])).toBe('Confirm delete');
    expect(
      deleteWords(work, SETUP, [
        project({ name: 'Day job', identityId: WORK }),
        project({ name: 'Side', identityId: null }),
        project({ name: 'Client', identityId: WORK }),
      ]),
    ).toBe('Delete? Day job, Client move to Personal');
  });

  /** What the last connection check found, as the host answers it. */
  let checks: ConnectionStatus[] = [];
  const copilotStatus = (id: ConnectionStatus['id'], account: string) => ({
    id,
    found: 'copilot',
    version: '1.0.0',
    signedIn: true,
    account,
    problem: null,
    fixes: [],
  });

  /** What the host answers: an update applied to the setup it holds. */
  let held: IdentitySetup = SETUP;
  function answer(method: string, params: unknown): IdentitySetup {
    if (method !== 'identities.update') return held;
    const { id, connections } = params as {
      id: string;
      connections?: Partial<IdentitySetup['identities'][number]['connections']>;
    };
    held = {
      ...held,
      identities: held.identities.map((one) =>
        one.id === id && connections
          ? { ...one, connections: { ...one.connections, ...connections } }
          : one,
      ),
    };
    return held;
  }

  function mount(projects: Partial<Project>[] = []) {
    held = SETUP;
    useConnectionNames({}, [
      WORK_CLAUDE,
      {
        ...WORK_CLAUDE,
        id: 'copilot-0a1b2c3d',
        harness: 'copilot',
        name: 'Work Copilot',
      },
    ]);
    useIdentitySetup(SETUP);
    const calls: { method: string; params: unknown }[] = [];
    const root = document.createElement('div');
    document.body.append(root);
    const hostEvents = new Set<(event: HostEvent) => void>();
    const opened: string[] = [];
    const context = {
      open: (target: string) => opened.push(target),
      api: {
        call: (method: string, params?: unknown) => {
          calls.push({ method, params });
          if (method === 'projects.list') return Promise.resolve(projects);
          if (method === 'connections.status') return Promise.resolve(checks);
          if (method.startsWith('identities.') && method.includes('eftover'))
            return Promise.resolve([]);
          if (method === 'identities.gitHubSignIn')
            return Promise.resolve({
              id: WORK,
              state: 'waiting',
              url: null,
              text: '',
              takesCode: false,
            });
          return Promise.resolve(answer(method, params));
        },
        onHostEvent: (listener: (event: HostEvent) => void) => {
          hostEvents.add(listener);
          return () => hostEvents.delete(listener);
        },
        onHostState: () => () => {},
        openExternal: () => Promise.resolve(),
        getBrowserProfiles: () => Promise.resolve(PROFILES),
        onBrowserProfiles: () => () => {},
      },
      onError: () => {},
      connected: () => true,
    } as unknown as SettingsContext;
    const part = identitiesSection.mount(root, context);
    part?.setConnected?.(true);
    part?.show?.();
    const emit = (event: HostEvent) => {
      for (const listener of hostEvents) listener(event);
    };
    return { root, calls, emit, opened };
  }

  it('links only the non-default identity to Gemini for a separate Google account', () => {
    const { root, opened } = mount();
    const notices = () =>
      [...root.querySelectorAll<HTMLElement>('.antigravity-account')].map(
        (n) => n.hidden,
      );
    expect(notices()).toEqual([true, false]);
    // It says what really works: Gemini CLI on its own connection, or `agy`.
    const words = root.querySelector('.antigravity-account:not([hidden])')!;
    expect(words.textContent).toContain('Gemini CLI on its own connection');
    expect(words.textContent).toContain('agy');
    root
      .querySelector<HTMLButtonElement>(
        '.antigravity-account:not([hidden]) button',
      )!
      .click();
    expect(opened).toEqual(['assistant#connection-gemini']);
    useIdentitySetup({ ...SETUP, defaultId: WORK });
    expect(notices()).toEqual([false, true]);
  });

  it('lists each identity with its connections, and marks the default', () => {
    const { root } = mount();
    const rows = [...root.querySelectorAll('.identity')];
    expect(
      rows.map((row) => row.querySelector<HTMLInputElement>('input')!.value),
    ).toEqual(['Personal', 'Work']);
    expect(rows[0]!.querySelector('.badge')?.textContent).toBe('Default');
    expect(rows[1]!.querySelector('.badge')).toBeNull();
    const workClaude = rows[1]!.querySelector<Picker>(
      `#identity-${WORK}-claude`,
    )!;
    expect(workClaude.value).toBe('claude-0a1b2c3d');
  });

  it('offers the GitHub account only on its identity', async () => {
    const { root, calls } = mount();
    held = {
      ...held,
      identities: held.identities.map((one) =>
        one.id === WORK
          ? { ...one, git: { ...NO_GIT, github: 'ada-work' } }
          : one,
      ),
    };
    useIdentitySetup(held);
    await Promise.resolve();
    const picker = root.querySelector<Picker>(`#identity-${WORK}-copilot`)!;
    expect(picker.choices.map((choice) => choice.text)).toContain(
      'Same as GitHub account (@ada-work)',
    );
    expect(
      root
        .querySelector<Picker>(`#identity-${PERSONAL}-copilot`)!
        .choices.some((choice) => choice.value === 'github'),
    ).toBe(false);
    picker.value = 'github';
    picker.dispatchEvent(new Event('change'));
    await Promise.resolve();
    expect(calls).toContainEqual({
      method: 'identities.update',
      params: { id: WORK, connections: { copilot: 'github' } },
    });
  });

  it('picks a Copilot connection for Work alone', async () => {
    const { root, calls } = mount();
    const picker = root.querySelector<Picker>(`#identity-${WORK}-copilot`)!;
    expect(picker.choices.map((choice) => choice.text)).toEqual([
      'Copilot CLI',
      'Work Copilot',
    ]);
    picker.value = 'copilot-0a1b2c3d';
    picker.dispatchEvent(new Event('change'));
    await Promise.resolve();
    expect(calls).toContainEqual({
      method: 'identities.update',
      params: { id: WORK, connections: { copilot: 'copilot-0a1b2c3d' } },
    });
    expect(held.identities[0]?.connections.copilot).toBe('copilot');
  });

  it("shows the GitHub login of each identity's Copilot connection", async () => {
    checks = [copilotStatus('copilot', '@ada')];
    const { root } = mount();
    await checkConnections({ call: () => Promise.resolve(checks) } as never);
    const notes = [
      ...root.querySelectorAll<HTMLElement>('[data-copilot-note]'),
    ];
    expect(notes.map((note) => note.textContent)).toEqual([
      'Signed in as @ada',
      'Signed in as @ada',
    ]);
    expect(notes.some((note) => note.classList.contains('identity-warn'))).toBe(
      false,
    );
  });

  it('warns when two connections report the same Copilot login', async () => {
    checks = [
      copilotStatus('copilot', '@ada'),
      copilotStatus('copilot-0a1b2c3d', '@ada'),
    ];
    const { root } = mount();
    // Work picks its own connection, which reads as the personal login.
    held = {
      ...held,
      identities: held.identities.map((one) =>
        one.id === WORK
          ? {
              ...one,
              connections: { ...one.connections, copilot: 'copilot-0a1b2c3d' },
            }
          : one,
      ),
    };
    useIdentitySetup(held);
    await checkConnections({ call: () => Promise.resolve(checks) } as never);
    const note = root.querySelector<HTMLElement>(
      `[data-copilot-note="${WORK}"]`,
    )!;
    expect(note.classList.contains('identity-warn')).toBe(true);
    expect(note.textContent).toContain('the same GitHub account as Personal');
    // A different login for Work: no warning.
    checks = [
      copilotStatus('copilot', '@ada'),
      copilotStatus('copilot-0a1b2c3d', '@ada-work'),
    ];
    await checkConnections({ call: () => Promise.resolve(checks) } as never);
    expect(note.classList.contains('identity-warn')).toBe(false);
    expect(note.textContent).toBe('Signed in as @ada-work');
  });

  it('adds an identity, renames one and picks its connections', async () => {
    const { root, calls } = mount();
    const name = root.querySelector<HTMLInputElement>('#identity-new-name')!;
    name.value = ' Client ';
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await Promise.resolve();
    expect(calls.at(-1)).toEqual({
      method: 'identities.add',
      params: { name: 'Client' },
    });

    const rename = root.querySelector<HTMLInputElement>(
      `#identity-name-${WORK}`,
    )!;
    rename.value = 'Office';
    rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(calls.at(-1)).toEqual({
      method: 'identities.update',
      params: { id: WORK, name: 'Office' },
    });

    const codex = root.querySelector<Picker>(`#identity-${PERSONAL}-codex`)!;
    codex.value = 'codex';
    codex.dispatchEvent(new Event('change'));
    expect(calls.at(-1)).toEqual({
      method: 'identities.update',
      params: { id: PERSONAL, connections: { codex: 'codex' } },
    });
  });

  it('saves an identity’s Git fields, and says what is wrong with one', () => {
    const { root, calls } = mount();
    const email = root.querySelector<HTMLInputElement>(
      `#identity-${WORK}-git-email`,
    )!;
    email.value = 'ada@work.example';
    email.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(calls.at(-1)).toEqual({
      method: 'identities.update',
      params: { id: WORK, git: { email: 'ada@work.example' } },
    });
    const key = root.querySelector<HTMLInputElement>(
      `#identity-${WORK}-git-sshKey`,
    )!;
    key.value = 'id_work';
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(calls.at(-1)?.params).toEqual({
      id: WORK,
      git: { email: 'ada@work.example' },
    });
    expect(root.querySelector('.identity-status')?.textContent).toBe(
      'Give the key file’s full path',
    );
  });

  it('signs an identity in to GitHub and shows the one-time code', async () => {
    const { root, calls, emit } = mount();
    const row = root.querySelectorAll('.identity')[1]!;
    row.querySelector<HTMLButtonElement>('[data-sign-in]')!.click();
    expect(calls.at(-1)).toEqual({
      method: 'identities.gitHubSignIn',
      params: { id: WORK },
    });
    await Promise.resolve();
    emit({
      type: 'event',
      event: 'identities.gitHubSignIn',
      data: {
        id: WORK,
        state: 'waiting',
        url: 'https://github.com/login/device',
        text: '! First copy your one-time code: ABCD-1234\n',
        takesCode: false,
      },
    });
    // The browser profiles came meanwhile and redrew the rows.
    expect(
      root.querySelectorAll('.identity')[1]!.querySelector('.ai-sign-in-said')
        ?.textContent,
    ).toContain('enter the code ABCD-1234');
    // Another identity's sign-in changes nothing here.
    expect(
      root
        .querySelectorAll('.identity')[0]!
        .querySelector('.ai-sign-in')
        ?.hasAttribute('hidden'),
    ).toBe(true);
  });

  it('keeps a first pick when a second one follows before the redraw', async () => {
    const { root, calls } = mount();
    const claude = root.querySelector<Picker>(`#identity-${WORK}-claude`)!;
    const codex = root.querySelector<Picker>(`#identity-${WORK}-codex`)!;
    claude.value = 'claude';
    claude.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve));
    codex.value = 'codex';
    codex.dispatchEvent(new Event('change'));
    // Each pick sends only its own tool, so neither undoes the other.
    expect(calls.filter((call) => call.method === 'identities.update')).toEqual(
      [
        {
          method: 'identities.update',
          params: { id: WORK, connections: { claude: 'claude' } },
        },
        {
          method: 'identities.update',
          params: { id: WORK, connections: { codex: 'codex' } },
        },
      ],
    );
  });

  it('keeps both picks made before the first answer lands', async () => {
    const { root, calls } = mount();
    const claude = root.querySelector<Picker>(`#identity-${WORK}-claude`)!;
    const codex = root.querySelector<Picker>(`#identity-${WORK}-gemini`)!;
    claude.value = 'claude';
    claude.dispatchEvent(new Event('change'));
    codex.value = 'gemini';
    codex.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(
      calls.filter((call) => call.method === 'identities.update'),
    ).toHaveLength(2);
    expect(held.identities.find((one) => one.id === WORK)!.connections).toEqual(
      OWN,
    );
  });

  it('warns about a sign-in a deleted identity left, and retries without it', async () => {
    const { root, calls, emit } = mount();
    emit({
      type: 'event',
      event: 'identities.leftovers',
      data: [
        { id: WORK, name: 'Work', github: 'me-work', reason: 'keyring locked' },
      ],
    });
    const warning = root.querySelector('.identity-leftover')!;
    expect(warning.textContent).toContain('Work was deleted');
    expect(warning.textContent).toContain('me-work');
    expect(warning.textContent).toContain('keyring locked');
    warning.querySelector('button')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(calls.at(-1)).toEqual({
      method: 'identities.cleanUpLeftover',
      params: { id: WORK },
    });
  });

  it('names the projects that move as they are when Delete is armed', async () => {
    const { root } = mount([
      { name: 'Day job', identityId: WORK },
      { name: 'Game', identityId: null },
    ]);
    const remove = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Delete',
    )!;
    remove.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(remove.textContent).toBe('Delete? Day job moves to Personal');
  });

  it('picks the browser profile an identity’s agents use', async () => {
    const { root, calls } = mount();
    await new Promise((resolve) => setTimeout(resolve));
    const work = root.querySelector<Picker>(`#identity-${WORK}-browser`)!;
    const personal = root.querySelector<Picker>(
      `#identity-${PERSONAL}-browser`,
    )!;
    expect(work.value).toBe('p-work');
    expect(personal.value).toBe('');
    personal.value = 'personal';
    personal.dispatchEvent(new Event('change'));
    expect(calls.at(-1)).toEqual({
      method: 'identities.update',
      params: { id: PERSONAL, browserProfile: 'personal' },
    });
  });

  it('sets what an identity’s runs do when a plan runs out', async () => {
    const { root, calls } = mount();
    await new Promise((resolve) => setTimeout(resolve));
    const personal = root.querySelector<HTMLElement>(
      `#identity-${PERSONAL}-limits`,
    )!;
    const pressed = () =>
      [...personal.querySelectorAll('button[aria-pressed="true"]')].map(
        (button) => button.textContent,
      );
    expect(pressed()).toEqual(['Wait for it to reset']);
    const next = personal.querySelector<HTMLButtonElement>(
      'button[data-value="next"]',
    )!;
    expect(next.textContent).toBe('Continue on the next tool');
    next.click();
    expect(calls.at(-1)).toEqual({
      method: 'identities.update',
      params: { id: PERSONAL, limits: { policy: 'next' } },
    });
    // Work's row has its own choice.
    expect(
      root.querySelector(`#identity-${WORK}-limits button[aria-pressed="true"]`)
        ?.textContent,
    ).toBe('Wait for it to reset');
  });

  it('reorders an identity’s tools with the buttons, Alt and the arrows, or a drag', async () => {
    const { root, calls } = mount();
    await new Promise((resolve) => setTimeout(resolve));
    const rows = () => [
      ...root.querySelectorAll<HTMLElement>(
        '.identity:first-of-type .identity-tool',
      ),
    ];
    expect(rows().map((row) => row.dataset['tool'])).toEqual([
      'claude',
      'codex',
      'gemini',
      'antigravity',
      'copilot',
    ]);
    const down = rows()[0]!.querySelector<HTMLButtonElement>(
      'button[aria-label="Move Claude Code down in Personal’s order"]',
    )!;
    down.click();
    expect(calls.at(-1)).toEqual({
      method: 'identities.update',
      params: {
        id: PERSONAL,
        limits: {
          order: ['codex', 'claude', 'gemini', 'antigravity', 'copilot'],
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve));
    // The first can't go up: its button stays but does nothing.
    const callsBefore = calls.length;
    const up = rows()[0]!.querySelector<HTMLButtonElement>(
      'button[aria-label^="Move Claude Code up"]',
    )!;
    expect(up.getAttribute('aria-disabled')).toBe('true');
    up.click();
    expect(calls).toHaveLength(callsBefore);
    rows()[4]!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowUp',
        altKey: true,
        bubbles: true,
      }),
    );
    expect(calls.at(-1)?.params).toEqual({
      id: PERSONAL,
      limits: {
        order: ['claude', 'codex', 'gemini', 'copilot', 'antigravity'],
      },
    });
  });

  it('keeps the order of tools while a drag is on', async () => {
    const { root, emit } = mount();
    await new Promise((resolve) => setTimeout(resolve));
    const first = root.querySelector<HTMLElement>('.identity-tool')!;
    first.dispatchEvent(
      new DragEvent('dragstart', {
        bubbles: true,
        dataTransfer: new DataTransfer(),
      }),
    );
    expect(first.parentElement?.dataset['dragging']).toBe('true');
    const list = first.parentElement!;
    emit({ type: 'event', event: 'identities.changed', data: SETUP } as never);
    expect(list.isConnected).toBe(true);
    first.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    expect(list.dataset['dragging']).toBeUndefined();
  });

  it('moves one tool to another place in the list', () => {
    expect(moveTool(['claude', 'codex', 'gemini'], 0, 2)).toEqual([
      'codex',
      'gemini',
      'claude',
    ]);
    expect(moveTool(['claude', 'codex', 'gemini'], 2, 0)).toEqual([
      'gemini',
      'claude',
      'codex',
    ]);
    expect(moveTool(['claude', 'codex'], 0, -1)).toEqual(['claude', 'codex']);
    expect(moveTool(['claude', 'codex'], 1, 2)).toEqual(['claude', 'codex']);
  });
});

describe('where an identity’s agents browse', () => {
  it('offers Settings › Browser’s choice by name, agents’ own, then each profile', () => {
    expect(
      browserChoices({ ...PROFILES, agentProfile: 'p-work' }).map(
        (choice) => choice.text,
      ),
    ).toEqual([
      'As in Settings › Browser (Work)',
      'Agents’ own profile',
      'Personal',
      'Work',
    ]);
    expect(browserChoices(undefined)[0]?.text).toBe(
      'As in Settings › Browser (agents’ own profile)',
    );
  });

  it('shows a deleted profile as Settings › Browser’s, which agents then get', () => {
    expect(browserPick({ browserProfile: 'p-gone' }, PROFILES)).toBe('');
    expect(browserPick({ browserProfile: 'p-work' }, PROFILES)).toBe('p-work');
    expect(browserPick({ browserProfile: AGENT_PROFILE_ID }, PROFILES)).toBe(
      AGENT_PROFILE_ID,
    );
    // Before the profiles come, the pick is kept.
    expect(browserPick({ browserProfile: 'p-gone' }, undefined)).toBe('p-gone');
  });
});

describe('the identity suggested for a linked folder', () => {
  const suggestion = { identityId: WORK, owner: 'acme-corp' };

  it('is shown until the project works as it, or it is deleted', () => {
    expect(shownSuggestion(suggestion, { identityId: null }, SETUP)).toEqual({
      name: 'Work',
      owner: 'acme-corp',
    });
    expect(
      shownSuggestion(suggestion, { identityId: WORK }, SETUP),
    ).toBeUndefined();
    expect(
      shownSuggestion(
        suggestion,
        { identityId: null },
        { ...SETUP, identities: SETUP.identities.slice(0, 1) },
      ),
    ).toBeUndefined();
  });

  it('asks after a link, offers the identity, and saves it on one click', async () => {
    useIdentitySetup(SETUP);
    let redraws = 0;
    const suggestions = createIdentitySuggestions({
      api: {
        call: ((method: string) =>
          Promise.resolve(
            method === 'identities.suggest' ? suggestion : null,
          )) as never,
      },
      changed: () => redraws++,
    });
    const game = project({ id: 'p1', name: 'Game' });
    const saved: string[] = [];
    const use = (id: string) => {
      saved.push(id);
      return Promise.resolve();
    };
    expect(suggestions.element(game, use)).toBeNull();
    suggestions.ask('p1');
    await new Promise((resolve) => setTimeout(resolve));
    expect(redraws).toBe(1);
    const offer = suggestions.element(game, use)!;
    expect(offer.textContent).toContain(
      'This repository is under acme-corp on GitHub, where Work has worked before.',
    );
    const accept = [...offer.querySelectorAll('button')].find(
      (button) => button.textContent === 'Use Work',
    )!;
    accept.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(saved).toEqual([WORK]);
    expect(suggestions.element(game, use)).toBeNull();
  });

  it('goes on Not now, and an answer to an older question does not bring it back', async () => {
    useIdentitySetup(SETUP);
    let answer!: (value: unknown) => void;
    const suggestions = createIdentitySuggestions({
      api: {
        call: (() => new Promise((resolve) => (answer = resolve))) as never,
      },
      changed: () => {},
    });
    const game = project({ id: 'p1', name: 'Game' });
    const use = () => Promise.resolve();
    suggestions.ask('p1');
    const first = answer;
    suggestions.ask('p1');
    answer(suggestion);
    await new Promise((resolve) => setTimeout(resolve));
    const offer = suggestions.element(game, use)!;
    [...offer.querySelectorAll('button')]
      .find((button) => button.textContent === 'Not now')!
      .click();
    expect(suggestions.element(game, use)).toBeNull();
    first(suggestion);
    await new Promise((resolve) => setTimeout(resolve));
    expect(suggestions.element(game, use)).toBeNull();
  });
});
