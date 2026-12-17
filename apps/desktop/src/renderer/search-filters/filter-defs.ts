import {
  SEARCH_IS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type SearchKind,
} from '@ariadne/contracts';
import type {
  FilterName,
  FilterProject,
  SearchFilters,
} from '@ariadne/database';
import {
  DAY_WORDS,
  dayFilter,
  IS_LABELS,
  KIND_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from './filter-words.ts';

/**
 * How a filter is set in the Filter menu: `choice` lists its values, one
 * of which is picked; `words` takes text (a phrase, a word to leave out);
 * `flag` is on or off.
 */
type FilterEntry = 'choice' | 'words' | 'flag';

/** A filter the Filter menu lists, with the typed form beside it. */
export interface FilterDef {
  name: FilterName;
  /** What the menu and the chip's button call it. */
  title: string;
  /** How it is typed in the box, so the mouse teaches the keyboard. */
  typed: string;
  entry: FilterEntry;
}

/**
 * Every filter the grammar knows, in the order the menu lists them. A new
 * filter in the grammar (#1697) adds its line here.
 */
export const FILTER_DEFS: readonly FilterDef[] = [
  { name: 'kind', title: 'Kind', typed: 'page:', entry: 'choice' },
  { name: 'project', title: 'Project', typed: '#', entry: 'choice' },
  { name: 'after', title: 'Changed after', typed: 'after:', entry: 'choice' },
  {
    name: 'before',
    title: 'Changed before',
    typed: 'before:',
    entry: 'choice',
  },
  { name: 'phrases', title: 'Exact phrase', typed: '"…"', entry: 'words' },
  { name: 'excluded', title: 'Leave out', typed: '-word', entry: 'words' },
  { name: 'titleOnly', title: 'Title only', typed: 'in:title', entry: 'flag' },
  {
    name: 'status',
    title: 'Status (tasks)',
    typed: 'status:',
    entry: 'choice',
  },
  {
    name: 'priority',
    title: 'Priority (tasks)',
    typed: 'priority:',
    entry: 'choice',
  },
  {
    name: 'from',
    title: 'From (mail)',
    typed: 'from:',
    entry: 'words',
  },
  {
    name: 'created',
    title: 'Created after',
    typed: 'created:',
    entry: 'choice',
  },
  { name: 'is', title: 'State', typed: 'is:', entry: 'choice' },
];

/** The kinds the menu offers, in the order of the window's tabs. */
const KIND_ORDER: readonly SearchKind[] = [
  'page',
  'task',
  'run',
  'chat',
  'mail',
  'event',
  'file',
  'tab',
  'web',
];

/** One value a filter's menu offers: what picking it sets, or clears. */
export interface ValueChoice {
  label: string;
  /** What picking it sets; none clears the filter. */
  filters?: SearchFilters;
  checked: boolean;
  /** Leaves a gap above it. */
  separator?: boolean;
  /** A flag of a list filter (`is:`): picking it while ticked takes it off. */
  item?: string;
}

/** What the values of a filter depend on. */
export interface ValueContext {
  projects: readonly FilterProject[];
  now: Date;
  /** The filters in use now, to tick the value that is. */
  current: SearchFilters;
}

/** The words that clear each filter's menu. */
const CLEAR: Partial<Record<FilterName, string>> = {
  kind: 'Any kind',
  project: 'All projects',
  after: 'Any time',
  before: 'Any time',
  created: 'Any time',
  status: 'Any status',
  priority: 'Any priority',
  is: 'Any state',
};

/** The values of a `choice` filter, the first of which clears it. */
export function valueChoices(
  name: FilterName,
  { projects, now, current }: ValueContext,
): ValueChoice[] {
  const clear: ValueChoice = {
    label: CLEAR[name] ?? 'Any',
    checked: current[name] === undefined,
  };
  switch (name) {
    case 'kind':
      return [
        clear,
        ...KIND_ORDER.map((kind, index) => ({
          label: KIND_LABELS[kind],
          filters: { kind },
          checked: current.kind === kind,
          ...(index === 0 ? { separator: true } : {}),
        })),
      ];
    case 'project':
      return [
        clear,
        ...projects.map((project, index) => ({
          label: project.name,
          filters: { project: { id: project.id, name: project.name } },
          checked: current.project?.id === project.id,
          ...(index === 0 ? { separator: true } : {}),
        })),
      ];
    case 'status':
      return [
        clear,
        ...TASK_STATUSES.map((status, index) => ({
          label: STATUS_LABELS[status],
          filters: { status },
          checked: current.status === status,
          ...(index === 0 ? { separator: true } : {}),
        })),
      ];
    case 'priority':
      return [
        clear,
        ...TASK_PRIORITIES.map((priority, index) => ({
          label: PRIORITY_LABELS[priority],
          filters: { priority },
          checked: current.priority === priority,
          ...(index === 0 ? { separator: true } : {}),
        })),
      ];
    case 'is':
      return [
        clear,
        ...SEARCH_IS.map((flag, index) => ({
          label: IS_LABELS[flag],
          filters: { is: [flag] },
          item: flag,
          checked: current.is?.includes(flag) === true,
          ...(index === 0 ? { separator: true } : {}),
        })),
      ];
    case 'after':
    case 'before':
    case 'created':
      return [
        clear,
        ...DAY_WORDS.flatMap((words, index) => {
          const filters = dayFilter(name, words, now);
          return filters
            ? [
                {
                  label: `${words.charAt(0).toUpperCase()}${words.slice(1)}`,
                  filters,
                  checked: current[name]?.words.toLowerCase() === words,
                  ...(index === 0 ? { separator: true } : {}),
                },
              ]
            : [];
        }),
      ];
    default:
      return [];
  }
}
