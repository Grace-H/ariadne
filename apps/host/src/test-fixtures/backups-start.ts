import type { Backups } from '../backups/backups.ts';

/** Chooses `folder` and starts backing up, as the Backups panel does in two steps. */
export async function chooseAndStart(
  backups: Backups,
  folder: string,
): Promise<void> {
  await backups.setFolder(folder);
  await backups.start();
}
