import type { RpcMethodName } from '@ariadne/contracts';
import type { WorkingCopies } from './runs/working-copies.ts';
import type { HostContext, HostFeature } from './host-feature.ts';
import { rmdir } from 'node:fs/promises';
import { RpcError } from './rpc.ts';
import { duplicateProject } from './project-duplicate.ts';

type ProjectMethod = Exclude<
  Extract<RpcMethodName, `projects.${string}`>,
  | 'projects.activity'
  | 'projects.workspace'
  | 'projects.instructions'
  | 'projects.openInstructions'
  | 'projects.repositoryInstructions'
  | 'projects.followRepository'
  | 'projects.useRepositoryFileOnly'
  | 'projects.instructionsFile'
  | 'projects.saveInstructionsFile'
  | 'projects.undoInstructionsFile'
  | 'projects.memory'
  | 'projects.openMemory'
  | 'projects.useMyMemory'
  | 'projects.remember'
  | 'projects.runNotes'
  | 'projects.removeNote'
  | 'projects.editNote'
  | 'projects.memorySeen'
  | 'projects.sharedFolder'
  | 'projects.makeSharedFolder'
  | 'projects.setSharedFolder'
>;

/** Projects and their linked folders. */
export function projectFeature(
  {
    workspace: { projects, instructions, sharedFolders },
    clients,
  }: HostContext,
  copies: WorkingCopies,
): HostFeature<ProjectMethod> {
  projects.onChange(({ origin }) =>
    clients.broadcast(
      { type: 'event', event: 'projects.changed', data: {} },
      (connection) => connection !== origin,
    ),
  );
  return {
    handlers: {
      'projects.list': () => projects.list(),
      'projects.create': (
        { name, icon, folders, kind, identityId, instructionsFrom },
        connection,
      ) => {
        if (instructionsFrom !== undefined) {
          const from = projects.get(instructionsFrom);
          if (instructions.markdownOf(instructionsFrom) === undefined)
            throw new RpcError(
              'bad_request',
              `${from.name} has no instructions to copy`,
            );
        }
        const made = projects.add({ name, icon, folders, kind }, connection);
        try {
          const named =
            identityId === undefined
              ? made
              : projects.update(made.id, { identityId }, connection);
          if (instructionsFrom !== undefined)
            instructions.copy(instructionsFrom, made.id);
          return named;
        } catch (error) {
          // Nothing half-made is left for a retry to double.
          projects.delete(made.id, connection);
          throw error;
        }
      },
      'projects.duplicate': ({ id, name }, connection) =>
        duplicateProject({ projects, instructions }, id, name, connection),
      'projects.update': ({ id, ...fields }, connection) =>
        projects.update(id, fields, connection),
      'projects.move': ({ id, index }, connection) =>
        projects.move(id, index, connection),
      'projects.addFolder': ({ id, path }, connection) =>
        projects.addFolder(id, path, connection),
      'projects.moveFolder': ({ id, path, to }, connection) =>
        projects.moveFolder(id, path, to, connection),
      'projects.removeFolder': ({ id, path }, connection) =>
        projects.removeFolder(id, path, connection),
      'projects.delete': async ({ id, removeSharedFolder }, connection) => {
        projects.get(id);
        await copies.removeProject(id);
        // The folder's path goes with the project: read it first.
        const folder = sharedFolders.pathOf(id);
        const deleted = projects.delete(id, connection);
        if (removeSharedFolder === true && folder !== null)
          await removeEmptyFolder(folder);
        return { deleted };
      },
    },
  };
}

/** Removes `path` only while nothing is in it; anything else stays. */
async function removeEmptyFolder(path: string): Promise<void> {
  await rmdir(path).catch(() => undefined);
}
