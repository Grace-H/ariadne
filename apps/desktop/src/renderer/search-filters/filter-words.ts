import {
  HOST_SEARCH_KINDS,
  localDay,
  MIN_TEXT_QUERY,
  type HostSearchKind,
  type SearchIs,
  type SearchKind,
  type TaskPriority,
  type TaskStatus,
} from '@ariadne/contracts';
import { dueText } from '../tasks/task-fields.ts';
import {
  canMatch,
  projectWords,
  readSearchDay,
  searchQueryOf,
  type FilterName,
  type FilterProject,
  type SearchFilters,
} from '@ariadne/database';

/** What each kind's chip says. */
export const KIND_LABELS: Record<SearchKind, string> = {
  page: 'Pages',
  task: 'Tasks',
  mail: 'Mail',
  event: 'Events',
  chat: 'Chats',
  run: 'Runs',
  file: 'Files',
  tab: 'Tabs',
  web: 'Web',
};

/** The task statuses `status:` takes, as the menu and chip say them. */
export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'In progress',
  done: 'Done',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  none: 'None',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const IS_LABELS: Record<SearchIs, string> = {
  open: 'Open',
  done: 'Done',
  starred: 'Starred',
  archived: 'Archived',
  unread: 'Unread',
};

/** A day as a chip says it: today, yesterday, 7 Dec, 14 Dec 2025. */
function dayWords(day: string, today: string): string {
  const text = dueText(day, today);
  return /^(Today|Tomorrow|Yesterday)$/.test(text) ? text.toLowerCase() : text;
}

/** What each filter's chip says, given the filters in use and today. */
const LABELS: {
  [N in FilterName]: (filters: SearchFilters, today: string) => string;
} = {
  kind: ({ kind }) => (kind ? KIND_LABELS[kind] : ''),
  project: ({ project }) => (project ? `#${project.name}` : ''),
  after: ({ after }, today) =>
    after ? `From ${dayWords(after.day, today)}` : '',
  before: ({ before }, today) =>
    before ? `Before ${dayWords(before.day, today)}` : '',
  phrases: ({ phrases }) =>
    (phrases ?? []).map((each) => `“${each}”`).join(' '),
  excluded: ({ excluded }) =>
    (excluded ?? []).map((each) => `−${each}`).join(' '),
  titleOnly: ({ titleOnly }) => (titleOnly ? 'Title only' : ''),
  status: ({ status }) => (status ? `Status: ${STATUS_LABELS[status]}` : ''),
  priority: ({ priority }) =>
    priority ? `Priority: ${PRIORITY_LABELS[priority]}` : '',
  from: ({ from }) => (from ? `From ${from}` : ''),
  created: ({ created }, today) =>
    created ? `Created from ${dayWords(created.day, today)}` : '',
  is: ({ is }) => (is ?? []).map((flag) => IS_LABELS[flag]).join(' · '),
};

/** What a filter's chip says, such as `Pages` or `From 7 Dec`. */
export const chipLabel = (
  name: FilterName,
  filters: SearchFilters,
  now: Date,
): string => LABELS[name](filters, localDay(now));

/** Whether `filters` narrows anything. */
export const hasFilters = (filters: SearchFilters): boolean =>
  Object.values(filters).some((value) => value !== undefined);

/** The filter `name` (after, before or created) for the day `words` name, if they name one. */
export function dayFilter(
  name: 'after' | 'before' | 'created',
  words: string,
  now: Date,
): SearchFilters | undefined {
  const found = readSearchDay(words.split(' '), now);
  return found ? { [name]: { day: localDay(found.day), words } } : undefined;
}

/** A suggestion under the box: picking it sets `filters` in place of `words`. */
export interface FilterSuggestion {
  label: string;
  /** What picking it sets; none for a name, which `text` types instead. */
  filters?: SearchFilters;
  /** A filter's name typed in place of the words (`status:`), to offer its values next. */
  text?: string;
  /** Said as the offer's tooltip: what the filter does. */
  hint?: string;
  /** Where the typed words it replaces start in the text; none for a kind. */
  from?: number;
}

/** Days offered after `after:` and `before:`, as typed. */
export const DAY_WORDS = [
  'today',
  'yesterday',
  'this week',
  'last week',
  'this month',
  'last month',
];

/** Most projects offered after `#`. */
const MAX_PROJECT_SUGGESTIONS = 5;

/** Most words of a project's name offered as it is typed. */
const MAX_NAME_WORDS = 4;

/**
 * The project name being typed at the end of `text` after a `#` that
 * starts a word, in lower case, and where the `#` is: `#cave g` while
 * `Cave Game` is typed. Undefined when no `#` is that close to the end.
 */
function projectTyped(
  text: string,
): { typed: string; from: number } | undefined {
  const from = text.lastIndexOf('#');
  if (from < 0 || (from > 0 && !/\s/.test(text.charAt(from - 1)))) {
    return undefined;
  }
  const typed = text.slice(from + 1).toLowerCase();
  const words = typed.split(/\s+/);
  // A finished word after it ends the name: `#cave plan ` is a search.
  if (words.length > MAX_NAME_WORDS || /\s$/.test(typed)) return undefined;
  return { typed, from };
}

/** Projects whose name starts as `typed` does, or has a word that does. */
function projectsTyped(
  projects: readonly FilterProject[],
  { typed, from }: { typed: string; from: number },
): FilterSuggestion[] {
  return projects
    .filter((project) => {
      const name = projectWords(project.name);
      return typed.includes(' ')
        ? name.join(' ').startsWith(typed)
        : name.some((each) => each.startsWith(typed));
    })
    .slice(0, MAX_PROJECT_SUGGESTIONS)
    .map((project) => ({
      label: `#${project.name}`,
      filters: { project: { id: project.id, name: project.name } },
      from,
    }));
}

/** The last word of `text`, if it runs to the end, and where it starts. */
function lastWord(text: string): { word: string; from: number } | undefined {
  const from = Math.max(text.lastIndexOf(' '), text.lastIndexOf('\t')) + 1;
  const word = text.slice(from);
  return word ? { word, from } : undefined;
}

/** The filters typed by name, offered as their first letters are typed. */
const NAMED: readonly { text: string; hint: string }[] = [
  { text: 'status:', hint: 'Task status: to do, in progress, done' },
  { text: 'priority:', hint: 'Task priority' },
  { text: 'from:', hint: 'Mail sender' },
  { text: 'is:', hint: 'Open, done, starred, archived or unread' },
  { text: 'created:', hint: 'Made on a day or later' },
  { text: 'after:', hint: 'Changed on a day or later' },
  { text: 'before:', hint: 'Changed before a day' },
  { text: 'in:title', hint: 'Look in titles only' },
];

/** Most letters of a filter's name typed before it is no longer offered. */
const MAX_NAME_LETTERS = 9;

/** Every filter you can type, for `?` in an empty box. */
const EVERY_FILTER: readonly { text: string; hint: string }[] = [
  {
    text: 'page:',
    hint: 'Only pages (also task:, mail:, chat:, run:, event:)',
  },
  { text: '#', hint: 'Only one project' },
  ...NAMED,
  { text: '"', hint: 'An exact phrase' },
  { text: '-', hint: 'Leave out a word' },
];

/** `status:`, `priority:` and `is:` take these values, as typed. */
const VALUE_WORDS: Record<
  'status' | 'priority' | 'is',
  readonly { typed: string; label: string; filters: SearchFilters }[]
> = {
  status: (Object.keys(STATUS_LABELS) as TaskStatus[]).map((status) => ({
    typed: status,
    label: STATUS_LABELS[status],
    filters: { status },
  })),
  priority: (Object.keys(PRIORITY_LABELS) as TaskPriority[]).map(
    (priority) => ({
      typed: priority,
      label: PRIORITY_LABELS[priority],
      filters: { priority },
    }),
  ),
  is: (Object.keys(IS_LABELS) as SearchIs[]).map((flag) => ({
    typed: flag,
    label: IS_LABELS[flag],
    filters: { is: [flag] },
  })),
};

/** The offers after `?` in an empty box, `in:title` as the box types it. */
function everyFilter(): FilterSuggestion[] {
  return EVERY_FILTER.map(({ text, hint }) => ({
    label:
      text.length === 1
        ? ({ '"': '"…"', '-': '-word', '#': '#' }[text] ?? text)
        : text,
    text,
    hint,
    from: 0,
  }));
}

/** The offers of a filter's name, as its first letters are typed. */
function namesTyped(last: { word: string; from: number }): FilterSuggestion[] {
  const typed = last.word.toLowerCase();
  if (typed.length < 2 || typed.length > MAX_NAME_LETTERS) return [];
  if (!/^[a-z]+$/.test(typed)) return [];
  return NAMED.filter((each) => each.text.startsWith(typed)).map(
    ({ text, hint }) => ({ label: text, text, hint, from: last.from }),
  );
}

/** The values of filter `name` that start as `typed` does, offered from `from`. */
function valuesTyped(
  name: string,
  typed: string,
  from: number,
  now: Date,
): FilterSuggestion[] {
  if (name === 'status' || name === 'priority' || name === 'is') {
    return VALUE_WORDS[name]
      .filter((value) => value.typed.startsWith(typed))
      .map((value) => ({ label: value.label, filters: value.filters, from }));
  }
  const edge =
    name === 'after' ? 'after' : name === 'before' ? 'before' : 'created';
  return DAY_WORDS.filter((words) => words.startsWith(typed)).flatMap(
    (words) => {
      const filters = dayFilter(edge, words, now);
      // The words as offered, "Last week"; the chip then names the day.
      const label = `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
      return filters ? [{ label, filters, from }] : [];
    },
  );
}

/**
 * What to offer under the box while `text` is typed: projects after a
 * `#`, days after `after:`, `before:` and `created:`, values after
 * `status:`, `priority:` and `is:`, the names of filters as their first
 * letters are typed, and every filter for `?` in an empty box. `#`
 * matches the start of any word of a project's name. Kinds are the
 * window's tabs (#1695).
 */
export function filterSuggestions(
  text: string,
  {
    projects,
    now,
  }: {
    projects: readonly FilterProject[];
    now: Date;
  },
): FilterSuggestion[] {
  if (text.trim() === '?') return everyFilter();
  const last = lastWord(text);
  const word = last?.word.toLowerCase() ?? '';
  const named = projectTyped(text);
  const offered = named ? projectsTyped(projects, named) : [];
  // `#` alone with no project like it is a word, such as `#tag`.
  if (offered.length > 0 || word.startsWith('#')) return offered;
  const valued = /^(after|before|created|status|priority|is):(.*)$/.exec(word);
  if (last && valued) {
    return valuesTyped(valued[1] ?? '', valued[2] ?? '', last.from, now);
  }
  return last ? namesTyped(last) : [];
}

/** What each kind is called in a sentence that starts with it. */
const SUBJECT: Record<SearchKind, string> = {
  page: 'Pages',
  task: 'Tasks',
  mail: 'Mail',
  event: 'Events',
  chat: 'Chats',
  run: 'Runs',
  file: 'Lines in files',
  tab: 'Open tabs',
  web: 'Sites',
};

/** The same, in the middle of one. */
const KIND_NAME: Record<HostSearchKind, string> = {
  page: 'pages',
  task: 'tasks',
  chat: 'chats',
  run: 'runs',
  mail: 'mail',
  event: 'events',
  web: 'sites',
};

/** The filters that only some kinds have anything to look at (#1697). */
const KIND_BOUND = ['status', 'priority', 'from', 'created', 'is'] as const;

/** Each such filter's name in a sentence, and what a kind lacks without it. */
const LACKS = {
  status: ['Status', 'have no status'],
  priority: ['Priority', 'have no priority'],
  from: ['Sender', 'have no sender'],
  created: ['Created', 'have no creation date'],
} as const;

/** Whether `kind` can hold the filter `name` (one flag of `is:`) alone. */
function holds(
  kind: SearchKind,
  name: (typeof KIND_BOUND)[number],
  filters: SearchFilters,
  flag?: SearchIs,
): boolean {
  const host = HOST_SEARCH_KINDS.find((each) => each === kind);
  if (!host) return false;
  const lone: SearchFilters = {
    [name]: name === 'is' ? [flag] : filters[name],
  };
  return canMatch(host, searchQueryOf(lone, ''));
}

/**
 * Why `kind` can't hold a status, priority, sender, creation day or state
 * filter of `filters`, in the words the palette shows when it finds
 * nothing; undefined when it can hold them all.
 */
function lackedBy(
  kind: SearchKind,
  filters: SearchFilters,
): string | undefined {
  for (const name of KIND_BOUND) {
    if (filters[name] === undefined) continue;
    if (name === 'is') {
      const flag = (filters.is ?? []).find(
        (each) => !holds(kind, 'is', filters, each),
      );
      if (flag) {
        return `${SUBJECT[kind]} can't be ${flag}. Remove the ${IS_LABELS[flag].toLowerCase()} filter to find them.`;
      }
    } else if (!holds(kind, name, filters)) {
      const [title, lacks] = LACKS[name];
      return `${SUBJECT[kind]} ${lacks}. Remove the ${title.toLowerCase()} filter to find them.`;
    }
  }
  return undefined;
}

/** Whether `filters` holds one of those filters that only some kinds have. */
export const hasKindBound = (filters: SearchFilters): boolean =>
  KIND_BOUND.some((name) => filters[name] !== undefined);

/** The names of the filters in `filters` that leave out some kind, as a sentence says them. */
function boundNames(filters: SearchFilters): string[] {
  return KIND_BOUND.flatMap((name) => {
    if (filters[name] === undefined) return [];
    const flags = name === 'is' ? (filters.is ?? []) : [undefined];
    const leaves = HOST_SEARCH_KINDS.some((kind) =>
      flags.some((flag) => !holds(kind, name, filters, flag)),
    );
    if (!leaves) return [];
    return name === 'is'
      ? flags.map((flag) => (flag ? IS_LABELS[flag] : ''))
      : [LACKS[name][0]];
  });
}

/**
 * The line under a search of every kind that a status, priority, sender,
 * creation day or state leaves some kinds out of: which kinds it keeps.
 */
export function leftOutLine(filters: SearchFilters): string | undefined {
  const names = boundNames(filters);
  if (names.length === 0) return undefined;
  const query = searchQueryOf(filters, '');
  const kept = HOST_SEARCH_KINDS.filter((kind) => canMatch(kind, query)).map(
    (kind) => KIND_NAME[kind],
  );
  const who =
    names.length > 1
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} apply`
      : `${names[0]} applies`;
  if (kept.length === 0)
    return `${who} to different kinds, so nothing can match both.`;
  const list =
    kept.length > 1
      ? `${kept.slice(0, -1).join(', ')} and ${kept.at(-1)}`
      : (kept[0] ?? '');
  return `${who} to ${list} only, so other kinds are left out.`;
}

/** Kinds that belong to no project, as the palette says so. */
const NO_PROJECT: Partial<Record<SearchKind, string>> = {
  mail: 'Mail has no project.',
  event: 'Events have no project.',
  tab: 'Tabs have no project.',
  web: 'Sites have no project.',
};

/**
 * What the palette says when a narrowed search finds nothing and the
 * filters themselves are why; undefined for the plain "Nothing found".
 */
export function narrowedEmptyText(
  query: { words: string; filters: SearchFilters },
  { hasFolders }: { hasFolders: boolean },
): string | undefined {
  const { filters } = query;
  const { kind } = filters;
  // A filter some kinds lack: the kind that lacks it, or the kinds it leaves out.
  const lacked = kind ? lackedBy(kind, filters) : leftOutLine(filters);
  if (lacked) return kind ? lacked : `Nothing found. ${lacked}`;
  return kindEmptyText(query, hasFolders);
}

/** What a search narrowed to files, a project or a date says when it finds nothing. */
function kindEmptyText(
  { words, filters }: { words: string; filters: SearchFilters },
  hasFolders: boolean,
): string | undefined {
  const { kind, project, after, before } = filters;
  if (kind === 'file') {
    if (after || before)
      return 'Lines in files have no date. Remove the date filter to find them.';
    if (words.trim().length < MIN_TEXT_QUERY)
      return `Type at least ${MIN_TEXT_QUERY} letters to search inside files.`;
    if (!hasFolders)
      return 'No matching PDF attachments. Choose a project with folders to search its files too.';
    return undefined;
  }
  const noProject = kind && NO_PROJECT[kind];
  if (project && noProject) {
    return `${noProject} Remove the project filter to find them.`;
  }
  if (words.trim() || after || before) return undefined;
  if (kind === 'event')
    return 'No events yet. Add a calendar in Calendar to find its events here.';
  if (kind === 'web') {
    return 'Type words to find sites, or add after: or before: to list visits.';
  }
  return undefined;
}
