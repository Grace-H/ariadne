import { PAGE_LINK_PREFIX } from '@ariadne/contracts';
import { $ } from '../../shell.ts';
import type { TreeContext } from './context.ts';
import { moveDialog } from './move-dialog.ts';
import type { TreePageActions } from './page-actions.ts';
import type { TreeList } from './tree-list.ts';

export interface Choice {
  /** What the menu says for page `id`. */
  label(id: string): string;
  id: string;
  /** Ctrl+K's title for it. */
  title: string;
  /** The key that does the same from the tree. */
  shortcut?: string;
  separator?: boolean;
  /** It takes the user somewhere (a page, a dialog), so search closes first. */
  opens?: boolean;
  /** Whether it is on offer for page `id` (Add or Remove favourite). */
  applies?(id: string): boolean;
  run(id: string): void | Promise<void>;
}

/** What the menu needs from the sidebar's Favourites. */
export interface FavouriteStars {
  isStarred(id: string): boolean;
  toggle(id: string): Promise<void>;
}

/**
 * What can be done to a page from its menu, from the tree row, the page's
 * header and Ctrl+K alike, in the order the menu lists them.
 */
export function createPageChoices(
  ctx: TreeContext,
  actions: TreePageActions,
  list: TreeList,
  stars: () => FavouriteStars,
): { choices: Choice[]; closeDialog(): void } {
  const { shell } = ctx;
  let closeDialog: (() => void) | undefined;
  const choices: Choice[] = [
    {
      id: 'rename',
      opens: true,
      label: () => 'Rename',
      title: 'Rename page',
      shortcut: 'F2',
      run: actions.rename,
    },
    {
      id: 'favourite',
      label: () => 'Add to favourites',
      title: 'Add page to favourites',
      applies: (id) => !stars().isStarred(id),
      run: (id) => stars().toggle(id),
    },
    {
      id: 'unfavourite',
      label: () => 'Remove from favourites',
      title: 'Remove page from favourites',
      applies: (id) => stars().isStarred(id),
      run: (id) => stars().toggle(id),
    },
    {
      id: 'duplicate',
      opens: true,
      label: () => 'Duplicate',
      title: 'Duplicate page',
      run: actions.duplicate,
    },
    {
      id: 'move',
      opens: true,
      label: () => 'Move to…',
      title: 'Move page to…',
      run(id: string) {
        const page = shell.pagesById.get(id);
        if (page)
          closeDialog = moveDialog(
            shell,
            page,
            (target) => shell.run(actions.movePage(id, target)),
            () => {
              closeDialog = undefined;
              if (document.activeElement === document.body)
                (
                  list.row(id) ??
                  (ctx.roving ? list.row(ctx.roving) : undefined) ??
                  $('#new-page')
                ).focus();
            },
          );
      },
    },
    {
      id: 'copyLink',
      label: () => 'Copy link',
      title: 'Copy page link',
      async run(id: string) {
        await shell.api.copyText(PAGE_LINK_PREFIX + id);
        shell.showNotice('Page link copied.');
      },
    },
    {
      id: 'newWindow',
      label: () => 'Open in new window',
      title: 'Open page in new window',
      run: actions.openInNewWindow,
    },
    {
      id: 'archive',
      label: () => 'Archive',
      title: 'Archive page',
      shortcut: 'E',
      applies: (id) => !shell.pagesById.get(id)?.archivedAt,
      run: actions.archivePage,
    },
    {
      id: 'unarchive',
      label: () => 'Restore from archive',
      title: 'Restore page from archive',
      applies: (id) => !!shell.pagesById.get(id)?.archivedAt,
      run: actions.unarchivePage,
    },
    {
      id: 'trash',
      label: () => 'Move to trash',
      title: 'Move page to trash',
      shortcut: 'Del',
      separator: true,
      run: actions.deletePage,
    },
  ];
  return {
    choices,
    closeDialog() {
      closeDialog?.();
      closeDialog = undefined;
    },
  };
}
