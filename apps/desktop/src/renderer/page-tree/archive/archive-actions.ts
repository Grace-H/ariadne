import { withLocalTitle } from '../local-title.ts';
import { nextFocus } from '../tree.ts';
import type { TreeContext } from '../parts/context.ts';

/** Archiving and restoring pages from the tree (#1226). */
export interface ArchiveActions {
  /** Takes the page and its subpages out of the tree; they stay findable. */
  archivePage(id: string): Promise<void>;
  /** Puts an archived page back in the tree. */
  unarchivePage(id: string): Promise<void>;
}

export function createArchiveActions(
  ctx: TreeContext,
  refresh: () => Promise<void>,
): ArchiveActions {
  const { shell } = ctx;
  const { api } = shell;
  const titleOf = (id: string) => {
    const page = shell.pagesById.get(id);
    return (page && withLocalTitle(shell, page).title) || 'Untitled';
  };

  return {
    /** Archives page `id`, with Undo; the page stays open if it was. */
    async archivePage(id) {
      if (shell.pagesById.get(id)?.archivedAt) return;
      const title = titleOf(id);
      const { archived } = await api.call('pages.archive', { id });
      // Focus goes to the page that took its place, not to the window.
      shell.focusedId = nextFocus(ctx.rows, id, archived);
      await refresh();
      shell.showNotice(
        `Archived “${title}”${archived.length > 1 ? ' and its subpages' : ''}. Find it under Archive at the bottom of the sidebar.`,
        {
          label: 'Undo',
          run: () =>
            shell.run(api.call('pages.unarchive', { id }).then(refresh)),
        },
      );
    },

    /** Puts archived page `id` back, with Undo that archives it again. */
    async unarchivePage(id) {
      const title = titleOf(id);
      await api.call('pages.unarchive', { id });
      await refresh();
      shell.showNotice(`Restored “${title}” to the tree.`, {
        label: 'Undo',
        run: () => shell.run(api.call('pages.archive', { id }).then(refresh)),
      });
    },
  };
}
