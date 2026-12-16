import type { ConnectionStatus, Project } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import {
  agentProblems,
  bringsLine,
  readyNotes,
  runAgent,
  type ReadyFacts,
} from './ready-agents.ts';

const ID = '00000000-0000-4000-a000-000000000001';

const project = (runDefaults?: Project['runDefaults']): Project =>
  ({ id: ID, name: 'Game', runDefaults }) as Project;

const status = (fields: Partial<ConnectionStatus>): ConnectionStatus => ({
  id: 'claude',
  found: '/usr/bin/claude',
  version: '2.1.0',
  signedIn: true,
  account: null,
  problem: null,
  fixes: [],
  ...fields,
});

const facts = (
  statuses: ConnectionStatus[],
  fields: Partial<ReadyFacts> = {},
): ReadyFacts => ({
  project: project(),
  states: undefined,
  brings: undefined,
  statusOf: (id) => statuses.find((each) => each.id === id),
  connectionIn: (harness) => harness,
  nameOf: (id) => (id === 'claude' ? 'Claude Code' : id),
  identity: undefined,
  manyIdentities: false,
  ...fields,
});

describe('what Ready to work says about agents', () => {
  it('starts from Claude Code, or the project’s default agent', () => {
    expect(runAgent(project())).toBe('claude');
    expect(
      runAgent(
        project({
          harness: 'codex',
          model: null,
          permissionMode: 'ask',
          queue: false,
        }),
      ),
    ).toBe('codex');
  });

  it('says nothing while the check is on its way', () => {
    expect(agentProblems(facts([]))).toEqual([]);
    expect(readyNotes(facts([]))).toEqual([]);
  });

  it('names a connection that is not signed in, not installed, or has a problem', () => {
    const why = (s: ConnectionStatus) =>
      agentProblems(facts([s]))[0] as { why: string };
    expect(why(status({ signedIn: false })).why).toContain('isn’t signed in');
    expect(why(status({ found: null, signedIn: null })).why).toContain(
      'isn’t installed',
    );
    expect(why(status({ problem: 'It would use an API key.' })).why).toBe(
      'It would use an API key.',
    );
  });

  it('names the identity, and the GitHub account its pull requests use', () => {
    const identity = {
      name: 'Work',
      git: { name: null, email: null, github: 'acme-dev', sshKey: null },
    } as never;
    const notes = readyNotes(
      facts([status({})], { identity, manyIdentities: true }),
    );
    expect(notes.map((note) => note.text)).toEqual([
      'Runs use Claude Code on your Claude subscription.',
      'Works as Work: Git and pull requests as acme-dev on GitHub.',
    ]);
  });
});

describe('what a repository brings', () => {
  it('lists a few names and counts the rest, and says nothing for none', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(
      bringsLine({
        root: '/r',
        name: 'game',
        mcpServers: many,
        skills: [],
        hooks: ['Stop'],
      })?.text,
    ).toBe('game brings 6 MCP servers (a, b, c, d and 2 more), 1 hook (Stop).');
    expect(
      bringsLine({
        root: '/r',
        name: 'game',
        mcpServers: [],
        skills: [],
        hooks: [],
      }),
    ).toBeUndefined();
  });
});
