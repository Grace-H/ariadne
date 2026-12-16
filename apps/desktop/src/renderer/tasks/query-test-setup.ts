import { taskSorts, type Task, type CustomField } from '@ariadne/contracts';
import type { Picker } from '../picker/picker.ts';
import { fieldProperties } from './fields-test-fake.ts';
import { DEFAULT_TABLE } from './table-settings.ts';
import { type TaskSort } from './task-fields.ts';
import { NO_FILTERS, type TaskFilters } from './view-filters.ts';
import { visible } from './task-columns.ts';
import type { TasksContext } from './tasks-context.ts';

export function filterTasks(
  tasks: Task[],
  filters: TaskFilters,
  today: string,
  current?: string,
  fields: CustomField[] = [],
) {
  return visible({
    tasks,
    filters,
    today: () => today,
    table: { ...DEFAULT_TABLE, sorts: taskSorts(filters.sort) },
    pinned: new Set<string>(),
    projects: () => [],
    archivedProjects: () => [],
    statuses: [],
    labels: [],
    milestones: [],
    properties: fieldProperties(fields),
    sprints: current
      ? [
          {
            id: current,
            closedAt: null,
            name: 'Now',
            startDate: today,
            endDate: today,
          },
        ]
      : [],
  } as Partial<TasksContext> as TasksContext);
}
export function sortTasks(
  tasks: Task[],
  sort: TaskSort,
  fields: CustomField[] = [],
) {
  return filterTasks(
    [...tasks].sort((a, b) => a.position - b.position),
    { ...NO_FILTERS, sort },
    '2026-12-09',
    undefined,
    fields,
  );
}

export function addFilter(
  root: HTMLElement,
  property: string,
  value: string,
  operator = 'is',
) {
  const panel = root.querySelector<HTMLElement>('#task-filter-panel')!;
  const pick = (name: string, key: string) => {
    const picker = [
      ...panel.querySelectorAll<Picker>(`[aria-label="${name}"]`),
    ].at(-1)!;
    picker.value = key;
    picker.dispatchEvent(new Event('change'));
  };
  [...panel.querySelectorAll('button')]
    .find((b) => b.textContent === 'Add filter')!
    .click();
  const field = [
    ...panel.querySelectorAll<Picker>('[aria-label="Property"]'),
  ].at(-1)!;
  const option = field.choices.find((c) => c.text === property)!;
  pick('Property', option.value);
  pick('Condition', operator);
  if (operator === 'is_empty' || operator === 'is_not_empty') return;
  const control = [
    ...panel.querySelectorAll<Picker>(`[aria-label="${property} value"]`),
  ].at(-1)!;
  pick(
    property + ' value',
    control.choices.find((c) => c.text === value)?.value ?? value,
  );
}

export function addSort(
  root: HTMLElement,
  property: string,
  direction = 'ascending',
) {
  const panel = root.querySelector<HTMLElement>('#task-sort-panel')!;
  [...panel.querySelectorAll('button')]
    .find((b) => b.textContent === 'Add sort')!
    .click();
  for (const [name, value] of [
    ['Sort by', property],
    ['Direction', direction],
  ] as const) {
    const picker = [
      ...panel.querySelectorAll<Picker>(`[aria-label="${name}"]`),
    ].at(-1)!;
    picker.value = picker.choices.find((c) => c.text === value)?.value ?? value;
    picker.dispatchEvent(new Event('change'));
  }
}
