/**
 * The menus of Edit sidebar's foot (#1220): **Add to sidebar**, which lists
 * every part and asks what a part that points at something should point at,
 * and **Reset…**, which starts the sidebar again from a kind.
 */
import { sidebarParts, type Project, type SavedView } from '@ariadne/contracts';
import { createMenuButton, type MenuChoice } from '../menu-button.ts';
import type { Shell } from '../shell.ts';
import { addRequest } from './add-part-dialog.ts';
import type { EditChanges } from './edit-changes.ts';
import type { EditPanel } from './edit-panel.ts';
import { addChoices, kindChoices, type AddChoice } from './part-edit.ts';

export interface EditMenusOptions {
  shell: Pick<Shell, 'pages' | 'api' | 'showNotice' | 'showError'>;
  view: Pick<EditPanel, 'addButton' | 'addMenu' | 'resetButton' | 'resetMenu'>;
  current(): Project | undefined;
  changes: Pick<EditChanges, 'change'>;
  /** Remembers the saved task views that were loaded for a question. */
  setViews(views: readonly SavedView[]): void;
}

export function wireEditMenus({
  shell,
  view,
  current,
  changes,
  setViews,
}: EditMenusOptions): void {
  async function add(choice: AddChoice): Promise<void> {
    const request = await addRequest(choice, {
      project: current,
      pages: () => shell.pages,
      views: async () => {
        const views = await shell.api.call('savedViews.list');
        setViews(views);
        return views;
      },
      opener: view.addButton,
    }).catch((error: unknown) => {
      shell.showError(error);
      return undefined;
    });
    const project = current();
    if (typeof request === 'string') shell.showNotice(request);
    else if (request && project)
      changes.change(
        project,
        request,
        request.part ? `switch:${request.part}` : undefined,
      );
  }

  createMenuButton<AddChoice & MenuChoice>({
    button: view.addButton,
    menu: view.addMenu,
    label: 'Add to sidebar',
    floating: true,
    choices: () =>
      addChoices(sidebarParts(current() ?? { sidebar: undefined })),
    choose: (choice) => void add(choice),
  });

  createMenuButton<MenuChoice & { kind: string }>({
    button: view.resetButton,
    menu: view.resetMenu,
    label: 'Reset the sidebar to a kind',
    floating: true,
    choices: () =>
      kindChoices().map(({ kind, label }, index) => ({
        kind,
        label,
        ...(index === 0 ? { group: 'Start again from' } : {}),
      })),
    choose: (choice) => {
      const project = current();
      const kind = kindChoices().find((k) => k.kind === choice.kind)?.kind;
      if (project && kind)
        changes.change(project, { action: 'use_kind', kind });
    },
  });
}
