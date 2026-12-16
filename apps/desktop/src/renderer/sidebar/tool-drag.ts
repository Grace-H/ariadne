/**
 * Dragging views along the tool bar and in or out of the menu behind ⋯
 * (#1217). An accent bar marks where the view will land; resting on ⋯ opens
 * the menu; dropping on ⋯ sends the view behind the bar.
 */
import type { Project } from '@ariadne/contracts';
import { dropIndex, moveView, type DropTarget } from './bar-order.ts';
import {
  carriesView,
  viewOf,
  VIEW_DRAG_TYPE,
  type Placed,
  type ToolBarDom,
} from './tool-bar-dom.ts';
import type { ToolMenu } from './tool-menu.ts';

export interface ToolDragOptions {
  menu: ToolMenu;
  placed(): Placed;
  saveOrder(project: Project, views: string[]): void;
  /** Places what changed in the projects while the drag held it back. */
  redraw(): void;
}

export interface ToolDrag {
  /** Whether a view is being dragged; a change then waits for its end. */
  hold(): boolean;
}

/** Where a drop lands, and the element to mark for it. */
interface Landing {
  target: DropTarget;
  mark: HTMLElement;
  where: 'before' | 'after' | 'end';
}

function clearMarks(): void {
  for (const node of document.querySelectorAll('[data-drop]'))
    node.removeAttribute('data-drop');
}

export function createToolDrag(
  dom: ToolBarDom,
  options: ToolDragOptions,
): ToolDrag {
  const { root, more, moreButton } = dom;
  /** The id of the view being dragged. */
  let dragging: string | undefined;
  /** A change that came during the drag, placed when it ends. */
  let late = false;

  /** Where a drag at `event` over `container` would drop. */
  function landing(event: DragEvent, container: HTMLElement): Landing {
    const over = (event.target as Element).closest<HTMLElement>('[data-tool]');
    if (over && container.contains(over) && over.dataset['tool'] !== dragging) {
      const box = over.getBoundingClientRect();
      const after =
        container === root
          ? event.clientX > box.left + box.width / 2
          : event.clientY > box.top + box.height / 2;
      const id = over.dataset['tool']!;
      return {
        target: after ? { after: id } : { before: id },
        mark: over,
        where: after ? 'after' : 'before',
      };
    }
    const side = container === root ? 'bar' : 'more';
    return { target: { side }, mark: container, where: 'end' };
  }

  function end(): void {
    options.menu.cancelSpring();
    clearMarks();
    for (const node of document.querySelectorAll('.tool-dragging'))
      node.classList.remove('tool-dragging');
    dragging = undefined;
    if (!late) return;
    late = false;
    options.redraw();
  }

  /** Saves the view `id` dropped on `target`, if that changes anything. */
  function drop(id: string, target: DropTarget): void {
    const { project, ordered } = options.placed();
    const index = project ? dropIndex(ordered, id, target) : undefined;
    // Released before saving, so the change shows at once.
    end();
    if (project && index !== undefined)
      options.saveOrder(project, moveView(ordered, id, index));
  }

  for (const container of [root, more]) {
    container.addEventListener('dragstart', (event) => {
      const id = viewOf(event.target);
      if (!id || !event.dataTransfer || !options.placed().project) return;
      event.dataTransfer.setData(VIEW_DRAG_TYPE, id);
      event.dataTransfer.effectAllowed = 'move';
      dragging = id;
      // After the browser drew its drag image, so it isn't faded too.
      const source = event.target as HTMLElement;
      requestAnimationFrame(() => source.classList.add('tool-dragging'));
    });
    container.addEventListener('dragend', end);
    container.addEventListener('dragover', (event) => {
      if (!dragging || !carriesView(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const { mark, where } = landing(event, container);
      const marked = document.querySelector('[data-drop]');
      if (marked === mark && marked.getAttribute('data-drop') === where) return;
      clearMarks();
      mark.setAttribute('data-drop', where);
    });
    container.addEventListener('dragleave', (event) => {
      if (!container.contains(event.relatedTarget as Node | null)) clearMarks();
    });
    container.addEventListener('drop', (event) => {
      const id = event.dataTransfer?.getData(VIEW_DRAG_TYPE);
      if (!id) return;
      event.preventDefault();
      drop(id, landing(event, container).target);
      if (container === root) options.menu.close(false);
    });
  }

  // A drag resting on ⋯ opens the menu, so a view can be dropped inside it;
  // dropping on ⋯ itself sends the view behind it.
  moreButton.addEventListener('dragenter', (event) => {
    if (dragging && carriesView(event)) options.menu.spring();
  });
  moreButton.addEventListener('dragleave', () => options.menu.cancelSpring());
  moreButton.addEventListener('dragover', (event) => {
    if (!dragging || !carriesView(event) || !event.dataTransfer) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    clearMarks();
    moreButton.setAttribute('data-drop', 'end');
  });
  moreButton.addEventListener('drop', (event) => {
    const id = event.dataTransfer?.getData(VIEW_DRAG_TYPE);
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    drop(id, { side: 'more' });
  });

  return {
    hold() {
      if (dragging) late = true;
      return dragging !== undefined;
    },
  };
}
