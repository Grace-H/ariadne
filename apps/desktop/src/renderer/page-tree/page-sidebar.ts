import type { ListChange, Page } from '@ariadne/contracts';
import { refreshPageLinks } from '@ariadne/editor';
import { $, type Shell } from '../shell.ts';
import { createPageIconControl } from '../page-icons/page-icon-control.ts';
import { createPageFlag } from '../page-flags.ts';
import {
  createDatabasePage,
  type DatabasePage,
} from '../databases/database-page.ts';
import { onLinkNames } from '../databases/link-names.ts';
import { buildTree, rowShowing, treeRows, type MoveTarget } from './tree.ts';
import type { TreeContext } from './parts/context.ts';
import { createFoldSet } from '../fold-set.ts';
import { createFoldKeeper } from './parts/folds.ts';
import { createNewPageControls } from './parts/new-page-controls.ts';
import { createPagesHeading } from './parts/pages-heading.ts';
import { createPageMenu, pageStars } from './parts/page-menu.ts';
import { createPageActions } from './parts/page-actions.ts';
import {
  createPageListing,
  projectOrder,
  shownPages,
} from './parts/listing.ts';
import {
  createEmptyPageSweep,
  type EmptyPageSweep,
} from './parts/empty-pages.ts';
import { createSidebarArchive } from './archive/sidebar-archive.ts';
import { createSidebarPeek } from './peek/sidebar-peek.ts';
import { createSidebarTrash } from './parts/sidebar-trash.ts';
import { createTreeList } from './parts/tree-list.ts';

export interface PageSidebarOptions {
  /** Called when pages were listed, renamed or deleted, for favourites. */
  onPagesChanged(): void;
  /** Called after tasks came back from the trash: the task view lists them. */
  onTasksRestored(): Promise<void>;
  /** The sidebar's Favourites, for the page menu's star. */
  favourites(): Parameters<typeof pageStars>[0];
}

export interface PageSidebar {
  refresh(): Promise<void>;
  /** Takes a `pages.changed` event: what a change did to the tree. */
  pagesChanged(change: ListChange<Page>): void;
  renderTree(): void;
  showEmpty(): void;
  openFirstShown(): Promise<void>;
  movePage(id: string, target: MoveTarget): Promise<void>;
  /** Enables the page buttons while the host is connected. */
  setConnected(connected: boolean): void;
  /** Lists the trash again, after this window deleted or restored tasks. */
  refreshTrash(): Promise<void>;
  /** The open page was closed: an empty untitled one goes to the trash. */
  pageLeft: EmptyPageSweep['left'];
  /** What page editors need to draw databases inside pages. */
  readonly editorOptions: DatabasePage['editorOptions'];
}

/**
 * The page tree in the sidebar: listing, opening, adding (also from a
 * template), moving by drag or keyboard, and deleting pages.
 */
export function createPageSidebar(
  shell: Shell,
  { onPagesChanged, onTasksRestored, favourites }: PageSidebarOptions,
): PageSidebar {
  const pageIcon = createPageIconControl(shell, onPagesChanged);
  const templateFlag = createPageFlag({
    shell,
    button: $<HTMLButtonElement>('#page-template'),
    flag: 'isTemplate',
    store: (id, isTemplate) =>
      shell.api.call('pages.setTemplate', { id, isTemplate }),
  });
  const databasePage = createDatabasePage(shell);
  // Tasks loaded or changed: relation chips read their titles again.
  onLinkNames(() => databasePage.render());
  const ctx: TreeContext = {
    shell,
    tree: $<HTMLUListElement>('#page-tree'),
    empty: $('#empty'),
    titleInput: $<HTMLTextAreaElement>('#page-title'),
    folds: createFoldSet('ariadne:tree-folded'),
    kept: new Set(),
    unfoldFirst: false,
    rows: [],
    roving: undefined,
    dragged: undefined,
  };
  const listing = createPageListing(ctx, {
    withPending: (pages) => pageIcon.withPending(pages),
    renderTree,
    refreshTrash: () => trash.refresh(),
    onPagesChanged,
  });
  const sweep = createEmptyPageSweep(ctx, { refresh: listing.refresh });
  const actions = createPageActions(ctx, {
    renderTree,
    refresh: listing.refresh,
    made: sweep.made,
  });
  const treeList = createTreeList(ctx, actions, {
    fold(id, folded) {
      if (ctx.folds.set(id, folded)) renderTree();
    },
    openMenu: (id, from) => pageMenu.openFor(id, from),
  });
  const pageMenu = createPageMenu(ctx, actions, treeList, () =>
    pageStars(favourites()),
  );
  const trash = createSidebarTrash(shell, {
    refresh: listing.refresh,
    onPagesChanged,
    onTasksRestored,
  });

  createSidebarPeek(ctx, treeList);
  const archive = createSidebarArchive(shell, ctx, actions);

  const keepFolds = createFoldKeeper(ctx);

  function renderTree(): void {
    const hadFocus = ctx.tree.contains(document.activeElement);
    keepFolds();
    const rows = treeRows(
      buildTree(shownPages(ctx), projectOrder(ctx)),
      ctx.folds.ids,
    );
    ctx.rows = rows;
    const shown = (id: string | undefined) => rowShowing(rows, shell.pages, id);
    ctx.roving =
      shown(shell.focusedId) ?? shown(shell.current?.id) ?? rows[0]?.page.id;
    treeList.setRows();
    pageMenu.render();
    if (hadFocus && ctx.roving) treeList.row(ctx.roving)?.focus();
    // Titles may have changed: link chips show the current ones.
    shell.pagesById = new Map(shell.pages.map((page) => [page.id, page]));
    if (shell.current) refreshPageLinks(shell.current.editor);
    templateFlag.render();
    databasePage.render();
    pageIcon.render();
    // Project names may have loaded since.
    trash.render();
    archive.render();
    shell.renderPageProject();
    shell.renderHome();
    // The sidebar's parts that point at pages show the current titles.
    ctx.tree.dispatchEvent(new Event('tree-drawn', { bubbles: true }));
  }

  const newPage = createNewPageControls(shell, actions);
  const pagesHeading = createPagesHeading(ctx, {
    addPage: () => shell.run(actions.createPage(null)),
    drawRows: () => treeList.setRows(),
    movePage: actions.movePage,
  });

  return {
    refresh: listing.refresh,
    pagesChanged: listing.pagesChanged,
    renderTree,
    showEmpty: listing.showEmpty,
    openFirstShown: listing.openFirstShown,
    movePage: actions.movePage,
    refreshTrash: () => trash.refresh(),
    pageLeft: sweep.left,
    editorOptions: databasePage.editorOptions,
    setConnected(connected) {
      newPage.setConnected(connected);
      pagesHeading.setConnected(connected);
      templateFlag.setConnected(connected);
      databasePage.setConnected(connected);
      pageIcon.setConnected(connected);
      pageMenu.setConnected(connected);
      trash.setConnected(connected);
      archive.setConnected(connected);
    },
  };
}
