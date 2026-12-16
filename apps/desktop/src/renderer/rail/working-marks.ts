import { showWorking } from '../run-activity/dot.ts';
import type { RunActivity } from '@ariadne/contracts';
import type { RunActivityFeed } from '../run-activity/feed.ts';
import { runsInProject } from '../run-activity/working.ts';

/**
 * Marks the tiles of projects an agent works in (#1223). The mark is the
 * tile's neighbour, not its child: the tile's own dot says what waits on the
 * user, and each says it in its own words. The marks change in place, when
 * the feed changes; the returned function marks again after the tiles draw.
 */
export function followWorkingTiles(
  activity: RunActivityFeed,
  tiles: () => readonly HTMLButtonElement[],
): () => void {
  const mark = (): void => markWorkingTiles(activity.list(), tiles());
  activity.onChange(mark);
  return mark;
}

function markWorkingTiles(
  working: readonly RunActivity[],
  tiles: readonly HTMLButtonElement[],
): void {
  for (const tile of tiles) {
    const row = tile.closest('li');
    if (row && tile.dataset.id)
      showWorking(
        row,
        runsInProject(working, tile.dataset.id),
        'in this project',
      );
  }
}
