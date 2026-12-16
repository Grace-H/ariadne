import {
  partsForKind,
  partTitle,
  sidebarParts,
  PROJECT_KIND_INFO,
  type Project,
  type SidebarPart,
} from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { createKindPicker } from '../../sidebar/kind-picker.ts';
import type { ProjectSettingsContext } from '../group.ts';

/**
 * The sidebar group's controls for its parts (#1218): show or hide each one,
 * and start the list again from a kind. Reordering and adding parts is the
 * sidebar's own edit mode (#1220).
 */
export function createPartControls(context: ProjectSettingsContext): {
  parts(project: Project): HTMLElement;
  fromKind(project: Project): HTMLElement;
} {
  /** Saves a new list of parts; Undo puts `before` back. */
  function saveParts(
    project: Project,
    parts: readonly SidebarPart[],
    focusKey: string,
    notice?: string,
  ): void {
    const before = [...sidebarParts(project)];
    context
      .save(project.id, { sidebar: { parts: [...parts] } })
      .then(() => {
        if (notice)
          context.showNotice(notice, {
            label: 'Undo',
            run: () => {
              context
                .save(project.id, { sidebar: { parts: before } })
                .catch(context.onError);
            },
          });
      })
      .catch((error: unknown) => {
        context.onError(error);
        context.redraw();
      })
      .finally(() => context.focus(focusKey));
  }

  function partToggle(project: Project, part: SidebarPart): HTMLElement {
    const box = el('input', { type: 'checkbox', checked: !part.hidden });
    box.dataset['focusKey'] = `sidebar:part:${part.id}`;
    box.addEventListener('change', () =>
      saveParts(
        project,
        sidebarParts(project).map((p) =>
          p.id === part.id ? { ...p, hidden: !box.checked } : p,
        ),
        `sidebar:part:${part.id}`,
      ),
    );
    return el(
      'label',
      { className: 'setting-check' },
      box,
      `Show ${partTitle(part)}`,
    );
  }

  function parts(project: Project): HTMLElement {
    const list = el(
      'div',
      { className: 'sidebar-part-list' },
      ...sidebarParts(project).map((part) => partToggle(project, part)),
    );
    list.id = 'project-settings-sidebar-parts';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Parts of the sidebar');
    return list;
  }

  function fromKind(project: Project): HTMLElement {
    const picker = createKindPicker({ label: 'Start the sidebar from' });
    const apply = button('Start again', () => {
      const kind = picker.kind();
      saveParts(
        project,
        partsForKind(kind),
        'sidebar:kind',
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

  return { parts, fromKind };
}
