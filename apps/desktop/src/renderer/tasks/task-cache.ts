import type { TableContent } from './task-columns.ts';
import type { TasksContext } from './tasks-context.ts';

/** Everything the visible tasks and the list's groups are made from; a new value means redo. */
export function cacheInputs(context: TasksContext): readonly unknown[] {
  return [
    context.tasks,
    context.filters,
    context.layout,
    context.table.sorts,
    context.worked,
    context.properties,
    context.project,
    context.labels,
    context.sprints,
    context.milestones,
    context.statuses,
    context.fields,
    context.today(),
    context.projects(),
    context.archivedProjects(),
    // Pinned tasks stay in view; the set changes in place.
    [...context.pinned].join(),
  ];
}

const last = new WeakMap<
  TasksContext,
  { inputs: readonly unknown[]; content: TableContent }
>();

/** The last table content while everything it is made from stands. */
export function cachedContent(
  context: TasksContext,
  compute: (context: TasksContext) => TableContent,
): TableContent {
  const inputs = cacheInputs(context);
  const hit = last.get(context);
  if (hit && inputs.every((input, at) => input === hit.inputs[at]))
    return hit.content;
  const content = compute(context);
  last.set(context, { inputs, content });
  return content;
}
