import { startingIdentity } from '../assign-identity.ts';
import { identityConnection } from '@ariadne/contracts';
import type { ConnectionsOut } from '../../limits/connections-out.ts';
import type { IdentityStore } from '../../identities/store.ts';
import type { ProjectStore } from '../../projects.ts';
import { runConnection, type RunRecords } from '../records/records.ts';

/**
 * Whether a queued run's plan is out of usage now, on the connection it
 * will start on: its own once it has started, else its chosen or project identity's
 * (#1052). The queue holds such a run until the plan is back, and until the
 * runs waiting for that plan have gone on first (`waitsOn`).
 */
export function queuedOut(
  deps: {
    records: RunRecords;
    projects: ProjectStore;
    identities: IdentityStore;
    out: Pick<ConnectionsOut, 'of'> | undefined;
    waitsOn: (connection: string) => boolean;
  },
  id: string,
): boolean {
  const { records, projects, identities, out, waitsOn } = deps;
  const row = records.require(id);
  // A retry after failed setup may have lost its choice. Let assignment
  // report the error on that run rather than blocking the whole queue.
  if (
    row.identityId === null &&
    row.chosenIdentityId !== null &&
    !identities.has(row.chosenIdentityId)
  )
    return false;
  const connection =
    row.identityId !== null
      ? runConnection(row)
      : identityConnection(
          startingIdentity(identities, projects, row),
          row.harness,
        );
  return out?.of(connection) !== undefined || waitsOn(connection);
}
