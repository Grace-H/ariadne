import type { WorkspaceDb } from '../db/index.ts';
import { repositoryOf } from '../git.ts';
import type { SetupRuns } from './setup-runs.ts';
import { recordSetupResult, setSetup, setupOf } from './store.ts';
import { suggestSetup } from './suggest.ts';

/**
 * Sets up a repository that was just cloned and linked (#1081): runs the
 * project's setup command for it, or the one its lock file suggests, which
 * is then kept as the project's, so Settings shows it and can run it again.
 * Answers a warning for a clone that is whole but whose setup failed or was
 * stopped, else null (also when there is nothing to set up).
 */
export async function setUpClone(
  {
    db,
    runs,
    changed,
  }: {
    db: Pick<WorkspaceDb, 'select' | 'insert' | 'delete'>;
    runs: SetupRuns;
    /** Tells the windows the project's repository settings changed. */
    changed: (projectId: string) => void;
  },
  { projectId, folder }: { projectId: string; folder: string },
  signal: AbortSignal,
): Promise<string | null> {
  const repository = await repositoryOf(folder);
  if (!repository) return null;
  const chosen = setupOf(db, projectId, repository.root);
  const command =
    chosen.command ?? (await suggestSetup(folder))?.command ?? null;
  if (command === null) return null;
  if (chosen.command === null) {
    setSetup(db, projectId, repository.root, { ...chosen, command });
    changed(projectId);
  }
  const result = await runs.run(
    `${projectId}\0${repository.root}`,
    command,
    folder,
    signal,
  );
  // A stopped clone is not a failed setup: only a command that ended counts.
  if (!signal.aborted) {
    recordSetupResult(db, projectId, repository.root, result);
    changed(projectId);
  }
  if (result.ok) return null;
  const tail = result.output.split('\n').slice(-6).join('\n').trim();
  return `Setting up with “${command}” failed${tail ? `:\n${tail}` : '.'}\nFix it in Settings › Projects › Repositories, then Run setup.`;
}
