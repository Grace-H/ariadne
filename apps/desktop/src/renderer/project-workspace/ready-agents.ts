import {
  RUN_HARNESSES,
  type ConnectionId,
  type ConnectionStatus,
  type Identity,
  type Project,
  type ProjectRepositoryBrings,
  type ProjectRepositoryStates,
  type RepositoryBrings,
  type RunHarness,
} from '@ariadne/contracts';
import { statusWords } from '../connection-state.ts';
import { plural } from '../plural.ts';

/*
 * What **Ready to work** says beyond the folders (#1083): the accounts the
 * project's runs use and whether each can start one, a setup command a
 * cloned project needs and whether it failed, and what the repositories
 * bring that agents pick up. Worked out from what the window already
 * knows; the strip draws it.
 */

/** Something that would stop a run, or leave a copy that can't build. */
export type AgentProblem =
  | {
      kind: 'agentOut';
      harness: RunHarness;
      connection: ConnectionId;
      /** The agent's name as the project's identity names it. */
      name: string;
      why: string;
    }
  | {
      kind: 'setupMissing';
      root: string;
      name: string;
      command: string;
      file: string;
    }
  | {
      kind: 'setupFailed';
      root: string;
      name: string;
      command: string;
      output: string;
    };

/** A line that says all is well (or what is there), with nothing to fix. */
export interface ReadyNote {
  key: string;
  text: string;
  /** Full detail, shown on hover. */
  title?: string;
}

/** What the window knows that readiness is worked out from. */
export interface ReadyFacts {
  project: Project;
  /** Its repositories as on disk, once the host answered. */
  states: ProjectRepositoryStates | undefined;
  brings: ProjectRepositoryBrings | undefined;
  /** The last check of a connection; undefined while none answered. */
  statusOf(id: ConnectionId): ConnectionStatus | undefined;
  /** The connection the project's identity picks for an agent. */
  connectionIn(harness: RunHarness): ConnectionId;
  /** What the project's identity names a connection. */
  nameOf(id: ConnectionId): string;
  /** Who the project works as, when there is more than one identity. */
  identity: Identity | undefined;
  /** Whether there is more than one identity to tell apart. */
  manyIdentities: boolean;
}

/** The agent new runs in the project start with. */
export const runAgent = (project: Pick<Project, 'runDefaults'>): RunHarness =>
  project.runDefaults?.harness ?? 'claude';

/** Where the agent stands: a problem, a note, or nothing while its check is on its way. */
function agentLine(facts: ReadyFacts): AgentProblem | ReadyNote | undefined {
  const harness = runAgent(facts.project);
  const connection = facts.connectionIn(harness);
  const status = facts.statusOf(connection);
  const name = facts.nameOf(connection);
  const words = statusWords(status);
  if (words.state === 'checking') return undefined;
  if (status && words.state === 'off')
    return {
      kind: 'agentOut',
      harness,
      connection,
      name,
      why: `${name} isn’t installed on this computer, so runs can’t start.`,
    };
  if (status && (words.state === 'attention' || status.signedIn === false))
    return {
      kind: 'agentOut',
      harness,
      connection,
      name,
      why:
        status.signedIn === false
          ? `${name} isn’t signed in to your ${RUN_HARNESSES[harness].account}, so runs stop at once.`
          : (status.problem ?? `${name} needs attention.`),
    };
  const account = status?.account ? ` as ${status.account}` : '';
  return {
    key: `agent:${connection}`,
    text: `Runs use ${name} on your ${RUN_HARNESSES[harness].account}${account}.`,
  };
}

/** What stops a run or a build in the project, most pressing first. */
export function agentProblems(facts: ReadyFacts): AgentProblem[] {
  const line = agentLine(facts);
  const agent = line && 'kind' in line ? [line] : [];
  const setup = (facts.states?.repositories ?? []).flatMap(
    (repository): AgentProblem[] => {
      const { command, suggested, last } = repository.setup;
      if (command === null && suggested)
        return [
          {
            kind: 'setupMissing',
            root: repository.root,
            name: repository.name,
            command: suggested.command,
            file: suggested.file,
          },
        ];
      // A result of an earlier command says nothing of the one set now.
      if (command !== null && last && !last.ok && last.command === command)
        return [
          {
            kind: 'setupFailed',
            root: repository.root,
            name: repository.name,
            command,
            output: last.output,
          },
        ];
      return [];
    },
  );
  return [...agent, ...setup];
}

const MAX_NAMES_SHOWN = 4;

/** `2 MCP servers (db, github)`, or '' for none. */
function listed(count: number, noun: string, names: readonly string[]): string {
  if (count === 0) return '';
  const shown = names.slice(0, MAX_NAMES_SHOWN).join(', ');
  const more =
    count > MAX_NAMES_SHOWN ? ` and ${count - MAX_NAMES_SHOWN} more` : '';
  return `${plural(count, noun)} (${shown}${more})`;
}

/** What one repository brings, in a sentence; undefined when nothing. */
export function bringsLine(
  repository: RepositoryBrings,
): ReadyNote | undefined {
  const parts = [
    listed(repository.mcpServers.length, 'MCP server', repository.mcpServers),
    listed(repository.skills.length, 'skill', repository.skills),
    listed(repository.hooks.length, 'hook', repository.hooks),
  ].filter(Boolean);
  if (parts.length === 0) return undefined;
  return {
    key: `brings:${repository.root}`,
    text: `${repository.name} brings ${parts.join(', ')}.`,
    title:
      'Agents working in this repository’s folder pick these up by themselves. Ariadne only lists them.',
  };
}

/** The lines that say what is in place: accounts, and what repositories bring. */
export function readyNotes(facts: ReadyFacts): ReadyNote[] {
  const line = agentLine(facts);
  const agent = line && !('kind' in line) ? [line] : [];
  const github = facts.identity?.git.github;
  const identity =
    facts.manyIdentities && facts.identity
      ? [
          {
            key: 'identity',
            text: github
              ? `Works as ${facts.identity.name}: Git and pull requests as ${github} on GitHub.`
              : `Works as ${facts.identity.name}.`,
          },
        ]
      : github
        ? [
            {
              key: 'identity',
              text: `Git and pull requests as ${github} on GitHub.`,
            },
          ]
        : [];
  const brings = (facts.brings?.repositories ?? []).flatMap((repository) => {
    const each = bringsLine(repository);
    return each ? [each] : [];
  });
  return [...agent, ...identity, ...brings];
}
