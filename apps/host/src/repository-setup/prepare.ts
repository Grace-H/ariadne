import type { WorkspaceDb } from '../db/index.ts';
import { copyIntoRunCopy } from './copy-files.ts';
import { runSetupCommand, type SetupStop } from './run-command.ts';
import { recordSetupResult, setupOf } from './store.ts';

/** What preparing a run's copy did, to show in the run's stream. */
export interface Prepared {
  /** The setup command that ran; null when the repository has none. */
  command: string | null;
  ok: boolean;
  output: string;
  /** Set when the run was stopped, or the command ran out of time. */
  stopped: SetupStop | null;
  /** Files copied in, and files left out with why. */
  copied: string[];
  skipped: { path: string; why: string }[];
}

/**
 * Sets up a new copy of a repository for a run's agent (#1081): copies the
 * ignored files the user chose from the repository's top folder, then runs
 * the setup command in the copy's working folder. Nothing is sent to the
 * agent before this ends.
 */
export async function prepareRunCopy({
  db,
  projectId,
  root,
  copyRoot,
  workdir,
  signal,
  started,
}: {
  db: Pick<WorkspaceDb, 'select' | 'insert'>;
  projectId: string;
  /** The repository's top folder. */
  root: string;
  /** The top folder of the run's copy of it. */
  copyRoot: string;
  /** The folder in the copy the agent starts in; the command runs here. */
  workdir: string;
  signal?: AbortSignal | undefined;
  /** Called once the command starts, with it. */
  started?: ((command: string) => void) | undefined;
}): Promise<Prepared> {
  const { command, copy } = setupOf(db, projectId, root);
  const files =
    copy.length > 0
      ? await copyIntoRunCopy(root, copyRoot, copy)
      : { copied: [], skipped: [] };
  if (command === null)
    return { command, ok: true, output: '', stopped: null, ...files };
  started?.(command);
  const result = await runSetupCommand(command, workdir, { signal });
  // How it ended is what Ready to work says; a stopped run says nothing of it.
  if (result.stopped !== 'cancelled')
    recordSetupResult(db, projectId, root, result);
  return {
    command,
    ok: result.ok,
    output: result.output,
    stopped: result.stopped,
    ...files,
  };
}
