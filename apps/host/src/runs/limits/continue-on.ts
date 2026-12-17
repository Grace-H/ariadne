import {
  connectionHarness,
  identityConnection,
  isFolderConnection,
  isRunLive,
  RunHarness,
  type AgentRun,
  type ConnectionId,
  type IdentitySetup,
} from '@ariadne/contracts';
import {
  runConnection,
  type RunRecords,
  type RunRow,
} from '../records/records.ts';
import { RunError } from '../run-error.ts';
import { folderGit, handoffBrief } from './handoff-brief.ts';

/*
 * **Continue on…** (#1053): a run goes on with another tool or account. The
 * run keeps its identity for Git and GitHub and its permission mode; the
 * target starts a new session in the same folder with a hand-off brief,
 * on its own default model. Another identity's account only ever by hand.
 */

export interface ContinueOnDeps {
  records: RunRecords;
  identities: () => IdentitySetup;
  /** A tool's name: "Codex". */
  toolName: (harness: RunHarness) => string;
  /** Whether the run's agent is working or being set up. */
  working: (id: string) => boolean;
  /** Launches the run with `text`; its timeline shows `note` instead. */
  send: (id: string, text: string, note: string) => Promise<AgentRun>;
  /** The folder's Git state for the brief; `folderGit` unless a test says. */
  git?: typeof folderGit;
}

/** The identity whose plan `connection` uses: the run's own if it has it. */
function owner(
  setup: IdentitySetup,
  row: RunRow,
  connection: ConnectionId,
  harness: RunHarness,
) {
  const has = (identity: IdentitySetup['identities'][number]) =>
    identityConnection(identity, harness) === connection;
  const own = setup.identities.find((each) => each.id === row.identityId);
  return own && has(own) ? own : setup.identities.find(has);
}

/** "Codex · Personal", or "Codex · Work (uses Work’s plan)". */
function continuedOn(
  setup: IdentitySetup,
  row: RunRow,
  connection: ConnectionId,
  tool: string,
): string {
  const harness = RunHarness.parse(connectionHarness(connection));
  const identity = owner(setup, row, connection, harness);
  if (!identity || setup.identities.length < 2) return tool;
  return identity.id === row.identityId || row.identityId === null
    ? `${tool} · ${identity.name}`
    : `${tool} · ${identity.name} (uses ${identity.name}’s plan)`;
}

/** The tool `connection` runs, or why the run can't continue on it. */
function targetOf(
  row: RunRow,
  connection: ConnectionId,
  working: boolean,
): RunHarness {
  if (working || isRunLive(row.status) || row.status === 'queued')
    throw new RunError('Stop the run before you continue it elsewhere.');
  if (row.where === 'cloud')
    throw new RunError('A cloud run goes on in its cloud session.');
  const target = connectionHarness(connection);
  if (target === 'local')
    throw new RunError('A local model can’t work on agent runs.');
  if (connection === runConnection(row))
    throw new RunError('This run already works on that connection.');
  return RunHarness.parse(target);
}

/** Runs being carried to another tool now: one Continue at a time each. */
const continuing = new Set<string>();

/** Whether run `id` is being carried to another tool now. */
export function isContinuing(id: string): boolean {
  return continuing.has(id);
}

/**
 * Continues run `id` on `connection`, with the user's `text` if any; the
 * timeline says `because` when the host chose (an identity's order).
 */
export async function continueOn(
  deps: ContinueOnDeps,
  id: string,
  connection: ConnectionId,
  how: { text?: string | undefined; because?: string | undefined } = {},
): Promise<AgentRun> {
  if (continuing.has(id))
    throw new RunError('This run is already moving to another tool.');
  continuing.add(id);
  try {
    return await carry(deps, id, connection, how);
  } finally {
    continuing.delete(id);
  }
}

async function carry(
  deps: ContinueOnDeps,
  id: string,
  connection: ConnectionId,
  {
    text,
    because,
  }: { text?: string | undefined; because?: string | undefined },
): Promise<AgentRun> {
  const { records } = deps;
  const first = records.require(id);
  targetOf(first, connection, deps.working(id));
  const git = await (deps.git ?? folderGit)(first.workdir ?? first.folder);
  // Git took a while: a reply or the limit's timer may have started it.
  const row = records.require(id);
  const harness = targetOf(row, connection, deps.working(id));
  const brief = handoffBrief({
    first: records.read(id, 0).events,
    last: records.read(id, 0, Number.MAX_SAFE_INTEGER).events,
    from: deps.toolName(row.harness),
    limited: row.status === 'limited',
    git,
    text,
  });
  const place = continuedOn(
    deps.identities(),
    row,
    connection,
    deps.toolName(harness),
  );
  const before = {
    harness: row.harness,
    connection: row.connection,
    sessionId: row.sessionId,
    model: row.model,
  };
  records.update(id, {
    harness,
    connection: isFolderConnection(connection) ? connection : null,
    sessionId: null,
    model: null,
  });
  try {
    const run = await deps.send(
      id,
      brief,
      `Continued on ${place}${because === undefined ? '' : ` because ${because}`}`,
    );
    if (text?.trim()) records.append(id, [{ kind: 'user', text }]);
    return text?.trim() ? records.announce(id) : run;
  } catch (error) {
    // Nothing started: the run stays where it was.
    if (records.require(id).sessionId === null) records.update(id, before);
    throw error;
  }
}
