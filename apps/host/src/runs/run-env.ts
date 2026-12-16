import {
  connectionEnv,
  type ConnectionFinder,
  type Env,
} from '../ai/sign-in-folder.ts';
import {
  gitAsEnv,
  gitHubFolder,
  readGitAs,
  type GitAs,
} from '../identities/git-as.ts';

/** What a run's identity sets over Git and `gh`'s environment. */
export function gitEnvOf(
  dataFolder: string | undefined,
  as: GitAs | undefined,
): Env {
  if (!as) return {};
  return gitAsEnv(as, {
    inherited: process.env,
    gitHubFolder:
      dataFolder === undefined
        ? undefined
        : gitHubFolder(dataFolder, as.identityId),
  });
}

/**
 * What a run sets over its agent's environment: its connection's sign-in
 * folder and its identity's Git and GitHub. Undefined once its connection
 * is removed.
 */
export function runEnvOf(
  connections: ConnectionFinder,
  dataFolder: string | undefined,
  row: { connection: string | null; gitAs: string | null },
): Env | undefined {
  const connection = connectionEnv(connections, row.connection);
  return (
    connection && {
      ...gitEnvOf(dataFolder, readGitAs(row.gitAs)),
      ...connection,
    }
  );
}
