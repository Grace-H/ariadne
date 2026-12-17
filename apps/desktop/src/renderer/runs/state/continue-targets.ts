import {
  IdentityHarness,
  identityConnection,
  projectIdentity,
  RunHarness,
  type AgentRun,
  type ConnectionId,
  type ConnectionStatus,
  type Identity,
  type IdentitySetup,
} from '@ariadne/contracts';
import type { MenuChoice } from '../../menu-button.ts';

/*
 * Where **Continue on…** can carry a run (#1053): its identity's other
 * tools that have room first, then other identities' accounts under
 * "Other identities", each saying whose plan it uses. Never the run's own
 * connection, one that is out of usage, or one its check found missing or
 * signed out.
 */

export interface ContinueTarget extends MenuChoice {
  connection: ConnectionId;
}

export interface TargetSources {
  setup: IdentitySetup | undefined;
  /** A connection's name in Settings › AI: "Codex", "Claude Code · Work". */
  nameOf: (id: ConnectionId) => string;
  /** Whether a connection is out of usage now. */
  isOut: (id: ConnectionId) => boolean;
  /** What the last check found; undefined until one answered. */
  statusOf: (id: ConnectionId) => ConnectionStatus | undefined;
}

/** Whether a connection can take the run: not out, found and signed in. */
function hasRoom(id: ConnectionId, sources: TargetSources): boolean {
  if (sources.isOut(id)) return false;
  const status = sources.statusOf(id);
  return !status || (status.found !== null && status.signedIn !== false);
}

/** The places run `run` can continue on, its own identity's first. */
export function continueTargets(
  run: Pick<AgentRun, 'connection' | 'identity'>,
  sources: TargetSources,
): ContinueTarget[] {
  const own = sources.setup
    ? projectIdentity(sources.setup, run.identity?.id ?? null)
    : undefined;
  const seen = new Set<ConnectionId>([run.connection]);
  /** A connection not listed yet that has room. */
  const fresh = (connection: ConnectionId) => {
    if (seen.has(connection)) return false;
    seen.add(connection);
    return hasRoom(connection, sources);
  };
  const mine = ownTargets(own, sources, fresh);
  const [first, ...rest] = otherTargets(own, sources, fresh);
  if (!first) return mine;
  const group = { group: 'Other identities', separator: mine.length > 0 };
  return [...mine, { ...first, ...group }, ...rest];
}

/** The run's identity's tools, named with it once there are several. */
function ownTargets(
  own: Identity | undefined,
  { setup, nameOf }: TargetSources,
  fresh: (connection: ConnectionId) => boolean,
): ContinueTarget[] {
  const named = own && (setup?.identities.length ?? 0) > 1;
  return RunHarness.options
    .map((harness) => (own ? identityConnection(own, harness) : harness))
    .filter(fresh)
    .map((connection) => ({
      connection,
      label: named ? `${nameOf(connection)} · ${own.name}` : nameOf(connection),
    }));
}

/** Other identities' accounts, under "Other identities", with whose plan. */
function otherTargets(
  own: Identity | undefined,
  { setup, nameOf }: TargetSources,
  fresh: (connection: ConnectionId) => boolean,
): ContinueTarget[] {
  const others = (setup?.identities ?? []).filter((each) => each !== own);
  return others.flatMap((identity) =>
    IdentityHarness.options
      .map((harness) => identityConnection(identity, harness))
      .filter(fresh)
      .map((connection) => ({
        connection,
        label: `${nameOf(connection)} · ${identity.name} (uses ${identity.name}’s plan)`,
      })),
  );
}
