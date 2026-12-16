import type { Page } from '@ariadne/contracts';
import { didAction } from '../../tips/actions.ts';
import type { TemplateChoice } from '../../template-menu.ts';
import { holdOpenPage } from '../../pending-page.ts';
import type { TreeContext } from './context.ts';

/** Making a page and opening it, with the open page held while it is on its way. */
export function createPageMaker(
  ctx: TreeContext,
  { renderTree, made }: { renderTree(): void; made(id: string): void },
) {
  const { shell } = ctx;
  const { api } = shell;

  /** Lists a page the host made, and opens it with its title focused. */
  async function openNew(
    page: Page,
    release: () => void = () => undefined,
  ): Promise<void> {
    // The host's change event may have listed it already.
    if (!shell.pages.some((p) => p.id === page.id)) shell.pages.push(page);
    shell.focusedId = page.id;
    renderTree();
    ctx.empty.hidden = true;
    shell.showPages(page.id);
    await shell.openPage(page.id);
    // A frozen page view takes no focus: let it go first.
    release();
    if (shell.current?.id === page.id) ctx.titleInput.focus();
  }

  /** A page is on its way: a second click makes no second page. */
  let creating = false;

  async function createPage(parentId: string | null): Promise<void> {
    if (creating) return;
    creating = true;
    // The open page takes no typing until the new one shows.
    const release = holdOpenPage();
    // A new subpage shows under its parent, not hidden in a fold.
    if (parentId) ctx.folds.set(parentId, false);
    try {
      const page = await api.call('pages.create', {
        parentId,
        projectId: shell.selectedProject ?? null,
      });
      didAction('page-created');
      made(page.id);
      await openNew(page, release);
    } finally {
      creating = false;
      release();
    }
  }

  async function createFromTemplate(choice: TemplateChoice): Promise<void> {
    if (!choice.template) return createPage(null);
    if (creating) return;
    creating = true;
    // The open page takes no typing until the new one shows.
    const release = holdOpenPage();
    try {
      // The host copies what it has stored: send the template's last edits first.
      if (choice.template.kind === 'page' && !(await shell.saveAll())) {
        throw new Error('Could not save the template; try again in a moment.');
      }
      const { page } = await api.call('pages.createFromTemplate', {
        template: choice.template,
        projectId: shell.selectedProject ?? null,
      });
      await openNew(page, release);
    } finally {
      creating = false;
      release();
    }
    // The title is the template's: selected, so typing replaces it.
    ctx.titleInput.select();
  }

  return { createPage, createFromTemplate, openNew };
}
