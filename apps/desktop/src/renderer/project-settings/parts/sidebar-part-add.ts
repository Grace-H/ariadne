import {
  partsForKind,
  PROJECT_KIND_INFO,
  sidebarParts,
  type SidebarPart,
  type Page,
  type Project,
  type SavedView,
  type SidebarChange,
} from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { createMenuButton, type MenuChoice } from '../../menu-button.ts';
import { createKindPicker } from '../../sidebar/kind-picker.ts';
import { addRequest } from '../../sidebar/add-part-dialog.ts';
import { addChoices, type AddChoice } from '../../sidebar/part-edit.ts';
import type { ProjectSettingsContext } from '../group.ts';

export interface AddControlDeps {
  pages(): readonly Page[];
  /** Loads the project's saved task views, for the question about one. */
  loadViews(): Promise<readonly SavedView[]>;
  change(project: Project, request: SidebarChange, focusKey: string): void;
}

/** **Add to sidebar**: a menu of every part, as in the sidebar's edit mode. */
export function addControl(
  context: Pick<ProjectSettingsContext, 'showNotice' | 'onError'>,
  project: Project,
  deps: AddControlDeps,
): HTMLElement {
  const opener = button('Add to sidebar', () => {});
  opener.dataset['focusKey'] = 'sidebar:add';
  const menuElement = el('div', { className: 'menu' });
  createMenuButton<AddChoice & MenuChoice>({
    button: opener,
    menu: menuElement,
    label: 'Add to sidebar',
    floating: true,
    choices: () => addChoices(sidebarParts(project)),
    choose: (choice) => {
      addRequest(choice, {
        project: () => project,
        pages: deps.pages,
        views: deps.loadViews,
        opener,
      }).then((request) => {
        if (typeof request === 'string') context.showNotice(request);
        else if (request) deps.change(project, request, 'sidebar:add');
      }, context.onError);
    },
  });
  const row = el('div', { className: 'settings-actions' }, opener, menuElement);
  row.id = 'project-settings-sidebar-add';
  return row;
}

/** **Reset the sidebar to** a kind: the parts a new project of it starts with. */
export function kindControl(
  save: (parts: readonly SidebarPart[], notice: string) => void,
): HTMLElement {
  const picker = createKindPicker({ label: 'Reset the sidebar to' });
  const apply = button('Reset', () => {
    const kind = picker.kind();
    save(
      partsForKind(kind),
      `The sidebar starts again from ${PROJECT_KIND_INFO[kind].name}.`,
    );
  });
  apply.dataset['focusKey'] = 'sidebar:kind';
  const row = el(
    'div',
    { className: 'settings-actions' },
    picker.element,
    apply,
  );
  row.id = 'project-settings-sidebar-kind';
  return row;
}
