import {
  completeLimitOrder,
  harnessCompany,
  identityConnection,
  type ConnectionId,
  type Identity,
  type RunHarness,
} from '@ariadne/contracts';

/*
 * The tool a run goes on with when its plan runs out and its identity says
 * **Continue on the next tool** (#1054): going down the identity's order
 * from the tool the run is on, the first tool of another company that is
 * signed in and has room. Only the identity's own connections are looked
 * at, so another identity's accounts are never used.
 */

export interface NextToolDeps {
  /** Whether the connection is out of usage now. */
  isOut: (connection: ConnectionId) => boolean;
  /** Whether the connection's tool is installed and signed in. */
  ready: (connection: ConnectionId) => Promise<boolean>;
}

export interface NextTool {
  harness: RunHarness;
  connection: ConnectionId;
}

/** The next tool for a run of `identity` that works on `from`, if any has room. */
export async function nextTool(
  deps: NextToolDeps,
  identity: Pick<Identity, 'connections' | 'limits'>,
  from: RunHarness,
): Promise<NextTool | undefined> {
  const order = completeLimitOrder(identity.limits.order);
  const below = order.slice(order.indexOf(from) + 1);
  for (const harness of below) {
    if (harnessCompany(harness) === harnessCompany(from)) continue;
    const connection = identityConnection(identity, harness);
    if (deps.isOut(connection)) continue;
    if (await deps.ready(connection)) return { harness, connection };
  }
  return undefined;
}
