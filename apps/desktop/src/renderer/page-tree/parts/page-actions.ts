import { pagePlace, type PageCopyUndo } from '@ariadne/contracts';
import { currentView } from '../../current-view.ts';
import { didAction } from '../../tips/actions.ts';
import type { TemplateChoice } from '../../template-menu.ts';
import { createPageMaker } from './page-create.ts';
import {
  createArchiveActions,
  type ArchiveActions,
} from '../archive/archive-actions.ts';
import { trashPage } from '../trash-page.ts';
import { nextFocus, type MoveTarget } from '../tree.ts';
import type { PageActions, TreeContext } from './context.ts';

/** Adding, moving and trashing pages from the tree. */
export interface TreePageActions extends PageActions, ArchiveActions {
  duplicate(id: string): Promise<void>;
  /** Opens the page with its title selected, ready to type a new one. */
  rename(id: string): Promise<void>;
  /** Opens the page in a window of its own, beside this one. */
  openInNewWindow(id: string): Promise<void>;
  /** Creates a page from a template at the top level and opens it. */
  createFromTemplate(choice: TemplateChoice): Promise<void>;
}

export function createPageActions(
  ctx: TreeContext,
  {
    renderTree,
    refresh,
    made,
  }: { renderTree(): void; refresh(): Promise<void>; made(id: string): void },
): TreePageActions {
  const { shell } = ctx;
  const { api } = shell;

  const { createPage, createFromTemplate, openNew } = createPageMaker(ctx, {
    renderTree,
    made,
  });

  async function duplicate(id: string): Promise<void> {
    const current = shell.current;
    const opened = shell.opens.last();
    const view = currentView();
    if (!(await shell.saveAll()))
      throw new Error('Could not save the page. Try again in a moment.');
    const { page, undo } = await api.call('pages.duplicate', { id });
    if (
      current === shell.current &&
      !opened.stale() &&
      view === currentView()
    ) {
      await openNew(page);
      if (shell.current?.id === page.id) ctx.titleInput.select();
    }
    shell.showNotice(`Created “${page.title}”.`, {
      label: 'Undo',
      run: () => shell.run(undoDuplicate(page.id, undo)),
    });
  }

  async function rename(id: string): Promise<void> {
    shell.showPages(id);
    if (shell.current?.id !== id) await shell.openPage(id);
    if (shell.current?.id !== id) return;
    ctx.titleInput.focus();
    ctx.titleInput.select();
  }

  async function openInNewWindow(id: string): Promise<void> {
    // The other window loads the page from the host: send edits first.
    if (!(await shell.saveAll()))
      throw new Error('Could not save the page. Try again in a moment.');
    await shell.api.openPageWindow(id);
  }

  async function undoDuplicate(id: string, undo: PageCopyUndo) {
    await trashPage(shell, id, undo);
    await refresh();
  }

  async function movePage(id: string, target: MoveTarget): Promise<void> {
    const page = shell.pagesById.get(id);
    if (!page) return;
    const before = pagePlace(shell.pages, page);
    const moved = await move(id, target);
    if (!moved) return;
    didAction('page-moved');
    const elsewhere =
      shell.selectedProject !== undefined &&
      moved.projectId !== shell.selectedProject;
    shell.showNotice(
      `Moved “${page.title || 'Untitled'}”.${elsewhere ? ' Choose All projects to see it in the list.' : ''}`,
      {
        label: 'Undo',
        run: () => shell.run(undoMove()),
      },
    );
    async function undoMove() {
      const now = shell.pagesById.get(id);
      if (
        !now ||
        now.parentId !== moved?.parentId ||
        now.position !== moved.position ||
        now.projectId !== moved.projectId
      )
        throw new Error('This page has moved again.');
      await move(id, before);
    }
  }

  async function move(id: string, target: MoveTarget) {
    const changed = await api.call('pages.move', { id, ...target });
    // A move never changes titles, and a rename may have landed meanwhile.
    const byId = new Map(changed.map((p) => [p.id, p]));
    shell.pages = shell.pages.map((p) => {
      const moved = byId.get(p.id);
      return moved ? { ...moved, title: p.title } : p;
    });
    shell.focusedId = id;
    // A page moved into a folded page shows there.
    const moved = byId.get(id);
    if (moved?.parentId) ctx.folds.set(moved.parentId, false);
    renderTree();
    return moved;
  }

  /** Moves a page and its subpages to the trash, where it can be restored. */
  async function deletePage(id: string): Promise<void> {
    const { title, deleted } = await trashPage(shell, id);
    // Focus goes to the page that took its place, not to the window.
    shell.focusedId = nextFocus(ctx.rows, id, deleted);
    await refresh();
    shell.showNotice(
      `Moved “${title}”${deleted.length > 1 ? ' and its subpages' : ''} to the trash. Restore it from Trash at the bottom of the sidebar.`,
      {
        label: 'Undo',
        run: () => shell.run(api.call('pages.untrash', { id }).then(refresh)),
      },
    );
  }

  return {
    ...createArchiveActions(ctx, refresh),
    createPage,
    createFromTemplate,
    duplicate,
    rename,
    openInNewWindow,
    movePage,
    deletePage,
  };
}
