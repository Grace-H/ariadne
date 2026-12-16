import type { Env } from '../ai/sign-in-folder.ts';
import type { IdentityStore } from './store.ts';
import { gitAsEnv, gitAsOf, gitHubFolder, type GitAs } from './git-as.ts';

/** Identity's Git and GitHub for work the host does for a project. */
export interface IdentityGitEnv {
  /** Who it works as. */
  as: GitAs;
  /** What it sets over a Git process's environment. */
  env: Env;
}

/**
 * The Git author and GitHub account of an identity (the default one when
 * `identityId` is null), and the environment that makes a Git process act
 * as it: the same for cloning, fetching and every other Git call the host
 * makes for a project, with no token read or stored.
 */
export function identityGit(
  {
    identities,
    dataFolder,
  }: {
    identities: Pick<IdentityStore, 'resolve' | 'setup'>;
    dataFolder?: string | undefined;
  },
  identityId: string | null,
): IdentityGitEnv {
  const identity = identities.resolve(identityId);
  const as = gitAsOf(identity, identity.id === identities.setup().defaultId);
  const env = gitAsEnv(as, {
    inherited: process.env,
    gitHubFolder:
      dataFolder === undefined
        ? undefined
        : gitHubFolder(dataFolder, as.identityId),
  });
  return { as, env };
}
