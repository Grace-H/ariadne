import type { Shell } from '../../shell.ts';
import { $ } from '../../shell.ts';
import type { TreeContext } from '../parts/context.ts';
import type { ArchiveActions } from './archive-actions.ts';
import { createArchivedNote } from './archived-note.ts';
import { createArchiveView } from './archive-view.ts';

/**
 * Everything the sidebar shows of the archive (#1226): the list at its foot,
 * the open page's Archived mark, and E on a row to archive it.
 */
export function createSidebarArchive(
  shell: Shell,
  ctx: TreeContext,
  actions: ArchiveActions,
) {
  const view = createArchiveView({
    root: $<HTMLDetailsElement>('#archive'),
    shell,
    restore: actions.unarchivePage,
  });
  const note = createArchivedNote(shell, actions.unarchivePage);
  ctx.tree.addEventListener('keydown', (event) => {
    const row = event.target as HTMLElement;
    if (
      event.key.toLowerCase() !== 'e' ||
      row.getAttribute('role') !== 'treeitem'
    )
      return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return;
    const id = row.dataset.id;
    if (!id) return;
    event.preventDefault();
    shell.run(actions.archivePage(id));
  });
  return {
    render() {
      view.render();
      note.render();
    },
    setConnected(connected: boolean) {
      view.setConnected(connected);
      note.setConnected(connected);
    },
  };
}
