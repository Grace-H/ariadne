import { identityConnection, isFolderConnection } from '@ariadne/contracts';
import { gitAsOf } from '../identities/git-as.ts';
import { projectIdentity, type IdentityStore } from '../identities/store.ts';
import type { ProjectStore } from '../projects.ts';
import type { RunRecords, RunRow } from './records/records.ts';

/** Resolve a queued choice only when checking its plan or taking its turn. */
export function startingIdentity(
  identities: IdentityStore,
  projects: ProjectStore,
  row: RunRow,
) {
  return row.chosenIdentityId === null
    ? projectIdentity(identities, projects, row.projectId)
    : identities.require(row.chosenIdentityId);
}

/**
 * Gives run `id` its chosen or project identity, and the Git
 * identity and connection that go with it, unless it has one or has started.
 */
export function assignIdentity(
  records: RunRecords,
  projects: ProjectStore,
  identities: IdentityStore,
  id: string,
): void {
  const row = records.require(id);
  if (row.identityId !== null || row.sessionId !== null) return;
  const identity = startingIdentity(identities, projects, row);
  const isDefault = identity.id === identities.setup().defaultId;
  const connection = identityConnection(identity, row.harness);
  records.update(id, {
    identityId: identity.id,
    identityName: identity.name,
    gitAs: JSON.stringify(gitAsOf(identity, isDefault)),
    connection: isFolderConnection(connection) ? connection : null,
  });
}

/** The Git identity a project's runs push and commit as. */
export function projectGitAs(
  identities: IdentityStore,
  projects: ProjectStore,
  projectId: string,
  identityId?: string,
) {
  const identity =
    identityId === undefined
      ? identities.resolve(projects.get(projectId).identityId)
      : identities.require(identityId);
  return gitAsOf(identity, identity.id === identities.setup().defaultId);
}
