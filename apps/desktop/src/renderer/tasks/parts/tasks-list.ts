import type { BulkTaskChange, Task, TaskStatus } from '@ariadne/contracts';
import { moveTo } from '../../task-statuses/statuses.ts';
import type { NewTaskTarget } from '../../new-task.ts';
import type { TaskControls } from '../task-controls.ts';
import { foldedGroups, setFolded } from '../folded-groups.ts';
import { isFiltered } from '../view-filters.ts';
import { listGroups, shownGroups, type ListGroup } from '../task-groups.ts';
import { scoped, grouped, type TasksContext } from '../tasks-context.ts';
import {
  DRAW_ALL_UP_TO,
  type VirtualList,
} from '../../virtual-list/virtual-list.ts';
import {
  galleryGrid,
  cardRows,
  cardSections,
  setChildren,
} from '../../databases/card-layouts.ts';
import { el } from '../../dom.ts';
import { taskCards } from './task-card.ts';
import { epicLanes } from './tasks-board.ts';
import { createListDrops } from './list-drops.ts';
import { createListGroupHead, type ListGroupHead } from './list-group-head.ts';

export interface TasksListOptions {
  context: TasksContext;
  controls: TaskControls;
  remove(task: Task, button: HTMLButtonElement): void;
  /** Starts adding a task in a group, from its +. */
  addIn(target: TaskStatus | NewTaskTarget): void;
  /** Changes tasks as the selection's bar does, so Ctrl+Z takes it back. */
  change(change: BulkTaskChange, ids: readonly string[]): void;
  /** Draws what waited for a drag to end. */
  drawWaiting(): void;
}

export interface TasksList {
  readonly board: HTMLElement;
  readonly hint: HTMLElement;
  readonly element: HTMLElement;
  /** Draws a section per group, or nothing when another layout shows. */
  render(): void;
  /** Draws a task's row and scrolls to it; false if the list doesn't show it. */
  reveal(id: string): boolean;
  /** The task being dragged, if any; redraws wait while one is. */
  readonly dragging: string | undefined;
  /** Ends a drag whose end the row never heard. */
  endStrayDrag(): void;
  /** Folds or unfolds every group shown. */
  foldAll(folded: boolean): void;
}

/** One group: its head, and its rows, of which long lists draw those in view. */
export interface Section {
  element: HTMLElement;
  head: ListGroupHead;
  list: HTMLUListElement;
  rows: Pick<VirtualList<Task>, 'setItems' | 'dispose' | 'reveal'>;
  /** The group as last drawn. */
  group: ListGroup;
}
/** Where a group's + puts a new task. */
function targetOf(context: TasksContext, group: ListGroup): NewTaskTarget {
  const probe = group.moveIn;
  return {
    name: group.name,
    ...(group.status ? { status: group.status } : {}),
    ...(group.projectStatus && moveTo(group.projectStatus).statusId
      ? { statusId: group.projectStatus.id }
      : {}),
    place: (task) => {
      const move = probe(task);
      if (move && 'fields' in move) context.setFields(task, move.fields);
    },
  };
}

/** Each group's count, or how many show of how many when filtered. */
function counts(
  context: TasksContext,
  groups: readonly ListGroup[],
): Map<string, string> {
  const filtered = isFiltered(context.filters);
  const totals = filtered
    ? new Map(
        listGroups(context, scoped(context)).map((g) => [
          g.key,
          g.tasks.length,
        ]),
      )
    : undefined;
  return new Map(
    groups.map((g) => {
      const total = totals?.get(g.key) ?? g.tasks.length;
      return [
        g.key,
        filtered && total > 0 ? `${g.tasks.length} of ${total}` : String(total),
      ];
    }),
  );
}

export function createTasksList(options: TasksListOptions): TasksList {
  const { context, controls } = options;
  const element = el('div', { className: 'task-sections' });
  const board = el('div', { className: 'task-board' });
  const hint = el('p', { id: 'task-board-hint', className: 'task-board-hint' });
  const sections = cardSections<Section>((s) => s.rows.dispose());
  const firstGroup = new Map<string, string>();
  let shownTotal = 0;
  const drops = createListDrops({ ...options, root: context.root });
  const sectionFor = makeSections(options, drops, firstGroup, () => shownTotal);
  function render() {
    const { layout, filters } = context;
    board.hidden = hint.hidden = layout !== 'board';
    element.hidden = layout !== 'list' && layout !== 'gallery';
    board.classList.toggle('grouped', grouped(context));
    element.classList.toggle('task-gallery', layout === 'gallery');
    element.dataset.grouping = filters.listGroup;
    hint.textContent =
      grouped(context) || filters.listGroup === 'status'
        ? 'Drag cards to move them, or press Alt and an arrow key on a selected card.'
        : 'Drag a card to another group or use Alt and the left or right arrow.';

    const folded = foldedGroups(context);
    firstGroup.clear();
    shownTotal = 0;

    function fill(group: ListGroup, count: string, lane?: string) {
      const id = [layout, filters.listGroup, lane, group.key].join('|');
      const plain = !lane && filters.listGroup === 'none';
      const closed = !plain && folded.has(group.key);
      if (!closed) {
        shownTotal += group.tasks.length;
        for (const t of group.tasks)
          if (!firstGroup.has(t.id)) firstGroup.set(t.id, group.key);
      }
      return sections.fill(
        id,
        () => sectionFor(group, lane),
        closed,
        (section) => {
          section.group = group;
          section.head.element.hidden = plain;
          section.head.draw(group, count, closed);
          section.rows.setItems(closed ? [] : group.tasks);
        },
      );
    }
    let nodes: HTMLElement[] = [];
    if (grouped(context)) nodes = epicLanes(context, controls, fill);
    else if (!board.hidden || !element.hidden) {
      const groups = shownGroups(context);
      const texts = counts(context, groups);
      nodes = groups.map((g) => fill(g, texts.get(g.key) ?? ''));
    }
    setChildren(board, board.hidden ? [] : nodes);
    setChildren(element, element.hidden ? [] : nodes);
    sections.finish();
  }
  return {
    element,
    board,
    hint,
    render,
    reveal(id) {
      return [...sections.values()].some(
        ({ rows, list }) => !list.hidden && rows.reveal(id) !== undefined,
      );
    },
    get dragging() {
      return drops.dragging;
    },
    endStrayDrag: () => drops.endStray(),
    foldAll(fold) {
      const keys = shownGroups(context).map((group) => group.key);
      setFolded(context, keys, fold);
      context.announce(fold ? 'Every group folded.' : 'Every group shown.');
      render();
    },
  };
}

function makeSections(
  options: TasksListOptions,
  drops: ReturnType<typeof createListDrops>,
  firstGroup: Map<string, string>,
  total: () => number,
) {
  const { context, addIn } = options;
  let made = 0;
  const row = taskCards(options, drops, firstGroup);
  function toggleFold(group: ListGroup) {
    const folded = foldedGroups(context).has(group.key);
    setFolded(context, [group.key], !folded);
    context.announce(group.name + (folded ? ' shown.' : ' folded.'));
    context.render();
  }
  return function sectionFor(group: ListGroup, lane?: string) {
    const { layout } = context;
    const section = el('section', {
      className: layout === 'board' ? 'task-column' : 'task-status',
    });
    if (lane) section.dataset.lane = lane;
    section.dataset.group = group.key;
    if (group.status) section.dataset.status = group.status;
    const titleId =
      group.status && !lane ? 'tasks-' + group.key : 'tasks-g' + String(++made);
    const list = el('ul', { id: titleId + '-rows' });
    const head = createListGroupHead({
      id: titleId,
      listId: list.id,
      fold: () => toggleFold(shown.group),
      add: () => addIn(targetOf(context, shown.group)),
    });
    list.setAttribute('aria-labelledby', titleId);
    section.append(head.element, list);
    const options = {
      key: (task: Task) => task.id,
      render: (task: Task) => row(task, shown),
      inViewOnly: () => total() > DRAW_ALL_UP_TO,
    };
    const shown: Section = {
      element: section,
      group,
      head,
      list,
      rows:
        layout === 'gallery'
          ? galleryGrid<Task>(list, {
              ...options,
              size: () => 'medium',
              rowHeight: 124,
              dragging: () => drops.dragging,
            })
          : cardRows<Task>({
              ...options,
              container: list,
              keep: () => [drops.dragging],
              rowHeight: layout === 'board' ? 110 : 40,
            }),
    };
    drops.accept(shown);

    return shown;
  };
}
