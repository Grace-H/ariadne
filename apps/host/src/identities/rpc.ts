import type {
  IdentityLeftover,
  IdentitySetup,
  RpcMethodName,
} from '@ariadne/contracts';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { GitHubSignIns } from './github-sign-in.ts';
import { suggestIdentity } from './suggest.ts';

type IdentityMethod = Extract<RpcMethodName, `identities.${string}`>;

/**
 * Identities: who Ariadne works as in each project. Told to every other
 * client when one changes; deleting one moves its projects to the default
 * and forgets its GitHub sign-in.
 */
export function identityFeature({
  db,
  workspace: { projects, identities: store },
  clients,
  dataFolder,
}: HostContext): HostFeature<IdentityMethod> {
  /** The identities as they are now, told to every client but `connection`. */
  const changed = (setup: IdentitySetup, connection: unknown) => {
    clients.broadcast(
      { type: 'event', event: 'identities.changed', data: setup },
      (other) => other !== connection,
    );
    return setup;
  };
  const gitHub = new GitHubSignIns({
    store,
    dataFolder,
    emit: (signIn) =>
      clients.broadcast({
        type: 'event',
        event: 'identities.gitHubSignIn',
        data: signIn,
      }),
    // Every client: the one that started the sign-in hears it this way too.
    changed: (setup) => changed(setup, undefined),
  });
  const broadcastLeftovers = (left: IdentityLeftover[]) =>
    clients.broadcast({
      type: 'event',
      event: 'identities.leftovers',
      data: left,
    });
  return {
    handlers: {
      'identities.list': () => store.setup(),
      'identities.add': ({ name, connections }, connection) =>
        changed(store.add(name, connections), connection),
      'identities.update': ({ id, ...fields }, connection) =>
        changed(store.update(id, fields), connection),
      'identities.setDefault': ({ id }, connection) =>
        changed(store.setDefault(id), connection),
      'identities.remove': async ({ id }, connection) => {
        const gone = store.has(id) ? store.resolve(id) : undefined;
        const setup = store.remove(id);
        // Every client hears of its projects' move, this one too: its
        // other windows share its connection.
        projects.clearIdentity(id);
        changed(setup, connection);
        // Its private Copilot folder goes with it: no stored sign-in stays behind.
        if (dataFolder !== undefined)
          await rm(join(dataFolder, 'copilot', id), {
            recursive: true,
            force: true,
          }).catch((error: unknown) => {
            console.error('[host] could not remove a Copilot folder', error);
          });
        const left = await gitHub
          .forget(id, {
            name: gone?.name ?? 'A deleted identity',
            login: gone?.git.github ?? null,
          })
          .catch((error: unknown) => {
            console.error('[host] could not forget a GitHub sign-in', error);
            return undefined;
          });
        if (left) {
          // The note on disk may have failed to write: still say so.
          const kept = await gitHub.leftovers();
          broadcastLeftovers(
            kept.some((one) => one.id === left.id) ? kept : [...kept, left],
          );
        }
        // Another window may have changed the setup during the sign-out:
        // answer with what is committed now, not what it was before.
        return store.setup();
      },
      'identities.suggest': ({ projectId }) =>
        suggestIdentity(
          {
            db,
            identities: () => store.setup(),
            project: (id) => {
              const { identityId, folders } = projects.get(id);
              return { identityId, folders: folders.map(({ path }) => path) };
            },
          },
          projectId,
        ),
      'identities.gitHubSignIn': ({ id }) => gitHub.start(id),
      'identities.gitHubSignInStop': ({ id }) => {
        gitHub.stop(id);
        return null;
      },
      'identities.leftovers': () => gitHub.leftovers(),
      'identities.cleanUpLeftover': async ({ id }) => {
        const left = await gitHub.cleanUp(id);
        broadcastLeftovers(left);
        return left;
      },
      'identities.gitHubSignOut': async ({ id }) => {
        await gitHub.signOut(id);
        return null;
      },
    },
    close() {
      gitHub.close();
      return Promise.resolve();
    },
  };
}
