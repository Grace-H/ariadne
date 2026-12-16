/**
 * Dragging a part by its grip over Edit sidebar's list (#1220): an accent
 * line marks where it lands; Esc while dragging cancels, as for any drag.
 */
import {
  sidebarParts,
  type Project,
  type SidebarChange,
} from '@ariadne/contracts';

export interface PartDrag {
  /** Makes `row`, the part `id`'s, draggable by its grip and a drop target. */
  attach(project: Project, row: HTMLElement, id: string): void;
  /** Whether a part is being dragged: a redraw then waits. */
  active(): boolean;
}

export function createPartDrag(
  list: HTMLElement,
  change: (
    project: Project,
    request: SidebarChange,
    focusKey?: string,
  ) => boolean,
): PartDrag {
  /** The id of the part being dragged. */
  let dragging: string | undefined;

  function clearMarks(): void {
    for (const node of list.querySelectorAll<HTMLElement>('[data-drop]'))
      delete node.dataset['drop'];
  }

  return {
    active: () => dragging !== undefined,
    attach(project, row, id) {
      const end = () => {
        row.draggable = false;
        dragging = undefined;
        clearMarks();
      };
      const grip = row.querySelector('.edit-grip');
      grip?.addEventListener('pointerdown', () => (row.draggable = true));
      // A plain click on the grip leaves nothing draggable behind.
      for (const name of ['pointerup', 'pointercancel'])
        grip?.addEventListener(name, () => {
          if (dragging === undefined) row.draggable = false;
        });
      row.addEventListener('dragstart', (event) => {
        dragging = id;
        event.dataTransfer?.setData('application/x-ariadne-part', id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', end);
      row.addEventListener('dragover', (event) => {
        if (dragging === undefined || dragging === id) return;
        event.preventDefault();
        clearMarks();
        const box = row.getBoundingClientRect();
        row.dataset['drop'] =
          event.clientY > box.top + box.height / 2 ? 'after' : 'before';
      });
      row.addEventListener('drop', (event) => {
        if (dragging === undefined || dragging === id) return;
        event.preventDefault();
        const all = sidebarParts(project);
        const from = all.findIndex((p) => p.id === dragging);
        let to = all.findIndex((p) => p.id === id);
        if (row.dataset['drop'] === 'after') to += 1;
        if (from < to) to -= 1;
        const moved = dragging;
        end();
        if (from >= 0 && to !== from)
          change(
            project,
            { action: 'move', part: moved, index: to },
            `grip:${moved}`,
          );
      });
    },
  };
}
