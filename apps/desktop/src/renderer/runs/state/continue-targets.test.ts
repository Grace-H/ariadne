import { DEFAULT_LIMITS } from '@ariadne/contracts';
import type { ConnectionId, IdentitySetup } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { continueTargets, type TargetSources } from './continue-targets.ts';

const PERSONAL = '00000000-0000-4000-8000-000000000001';
const WORK = '00000000-0000-4000-8000-000000000002';

const setup: IdentitySetup = {
  defaultId: PERSONAL,
  identities: [
    {
      id: PERSONAL,
      name: 'Personal',
      connections: {
        claude: 'claude',
        codex: 'codex',
        gemini: 'gemini',
        copilot: 'copilot',
      },
      git: { name: null, email: null, github: null, sshKey: null },
      browserProfile: null,
      limits: DEFAULT_LIMITS,
    },
    {
      id: WORK,
      name: 'Work',
      connections: {
        claude: 'claude-work0001',
        codex: 'codex',
        gemini: 'gemini',
        copilot: 'copilot',
      },
      git: { name: null, email: null, github: null, sshKey: null },
      browserProfile: null,
      limits: DEFAULT_LIMITS,
    },
  ],
};

const NAMES: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  antigravity: 'Antigravity CLI',
  copilot: 'Copilot CLI',
  'claude-work0001': 'Claude Code (Work)',
};

function sources(fields: Partial<TargetSources> = {}): TargetSources {
  return {
    setup,
    nameOf: (id: ConnectionId) => NAMES[id] ?? id,
    isOut: () => false,
    statusOf: () => undefined,
    ...fields,
  };
}

const run = {
  connection: 'claude' as const,
  identity: { id: PERSONAL, name: 'Personal' },
};

describe('continueTargets', () => {
  it("lists the identity's other tools, then other identities' accounts with whose plan", () => {
    expect(continueTargets(run, sources())).toEqual([
      { connection: 'codex', label: 'Codex · Personal' },
      { connection: 'gemini', label: 'Gemini CLI · Personal' },
      { connection: 'antigravity', label: 'Antigravity CLI · Personal' },
      { connection: 'copilot', label: 'Copilot CLI · Personal' },
      {
        connection: 'claude-work0001',
        label: 'Claude Code (Work) · Work (uses Work’s plan)',
        group: 'Other identities',
        separator: true,
      },
    ]);
  });

  it('leaves out connections that are out, missing or signed out', () => {
    const targets = continueTargets(
      run,
      sources({
        isOut: (id) => id === 'codex',
        statusOf: (id) =>
          id === 'gemini'
            ? {
                id,
                found: null,
                version: null,
                signedIn: null,
                account: null,
                problem: null,
                fixes: [],
              }
            : id === 'copilot'
              ? {
                  id,
                  found: 'copilot',
                  version: null,
                  signedIn: false,
                  account: null,
                  problem: null,
                  fixes: [],
                }
              : undefined,
      }),
    );
    expect(targets.map((target) => target.connection)).toEqual([
      'antigravity',
      'claude-work0001',
    ]);
  });

  it('names no identity while there is only one', () => {
    const one = { ...setup, identities: setup.identities.slice(0, 1) };
    expect(continueTargets(run, sources({ setup: one }))[0]).toEqual({
      connection: 'codex',
      label: 'Codex',
    });
  });
});
