/**
 * The question behind Add to sidebar for a part that points at something
 * (#1220): which page or database, which saved task view, or the address and
 * title of a link. Built-in parts need no question.
 */
import {
  MAX_SEARCH_PART_WORDS,
  MAX_SIDEBAR_PARTS,
  SEARCH_SINCE,
  sidebarParts,
  suggestSearchTitle,
  WebUrl,
  type SearchPartKind,
  type SearchSince,
  type Page,
  type Project,
  type SavedView,
  type SidebarChange,
  type SidebarPart,
  type SidebarPartType,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { modalDialog, setOthersInert } from '../modal.ts';
import { createPicker } from '../picker/picker.ts';
import type { AddChoice } from './part-edit.ts';

/** What the dialog chose, to add to the change that makes the part. */
type PartTarget = Pick<
  SidebarChange,
  'page' | 'savedView' | 'url' | 'title' | 'words' | 'searchKind' | 'since'
>;

/** What a smart section looks for, as the dialog asks and fills it. */
interface SearchValues {
  title: string;
  kind: SearchPartKind;
  words: string;
  since: SearchSince;
}

export interface AddPartQuestion {
  type: SidebarPartType;
  /** Editing a smart section: what it looks for now. */
  initial?: SearchValues;
  /** The project's pages and saved views the part could point at. */
  pages: readonly Page[];
  views: readonly SavedView[];
  /** The parts the sidebar has, to leave out what it already points at. */
  parts: readonly SidebarPart[];
  /** Where the keyboard goes back to. */
  opener: HTMLElement;
}

const HEADINGS: Partial<Record<SidebarPartType, string>> = {
  page: 'Add a page to the sidebar',
  database: 'Add a database to the sidebar',
  tasks: 'Add a task view to the sidebar',
  link: 'Add a link to the sidebar',
  search: 'Add a search to the sidebar',
};

const SINCE_WORDS: Record<SearchSince, string> = {
  any: 'Any time',
  today: 'Today',
  week: 'This week',
  month: 'This month',
};

/** The fields of a smart section: its title, what it looks in, the words and the time. */
function searchFields({ initial }: AddPartQuestion): {
  fields: HTMLElement[];
  read: () => PartTarget | undefined;
  first: HTMLElement;
} {
  const labelled = (text: string, field: HTMLElement) =>
    el(
      'label',
      { className: 'dialog-field' },
      el('span', { textContent: text }),
      field,
    );
  const title = el('input', {
    type: 'text',
    className: 'field',
    maxLength: 100,
    value: initial?.title ?? '',
    placeholder: 'Named after the search, such as Pages changed this week',
  });
  const kind = createPicker({
    className: 'field',
    label: 'Look in',
    choices: [
      { value: 'page', text: 'Pages' },
      { value: 'task', text: 'Tasks' },
    ],
    value: initial?.kind ?? 'page',
  });
  const words = el('input', {
    type: 'text',
    className: 'field',
    maxLength: MAX_SEARCH_PART_WORDS,
    value: initial?.words ?? '',
    placeholder:
      'Optional. Words, "a phrase", -leave out. Empty lists the latest.',
  });
  const since = createPicker({
    className: 'field',
    label: 'Changed',
    choices: SEARCH_SINCE.map((value) => ({
      value,
      text: SINCE_WORDS[value],
    })),
    value: initial?.since ?? 'any',
  });
  return {
    fields: [
      labelled('Look in', kind),
      labelled('Words', words),
      labelled('Changed', since),
      labelled('Title', title),
    ],
    first: kind,
    read: () => {
      const values = {
        kind: kind.value as SearchPartKind,
        words: words.value.trim(),
        since: since.value as SearchSince,
      };
      return {
        title: title.value.trim() || suggestSearchTitle(values),
        searchKind: values.kind,
        words: values.words,
        since: values.since,
      };
    },
  };
}

/** The things the part could point at: [value, words]. */
function candidates({
  type,
  pages,
  views,
  parts,
}: AddPartQuestion): [string, string][] {
  const pinnedPages = new Set(
    parts.flatMap((p) => ('pageId' in p ? [p.pageId] : [])),
  );
  const pinnedViews = new Set(
    parts.flatMap((p) => ('savedViewId' in p ? [p.savedViewId] : [])),
  );
  if (type === 'tasks')
    return views
      .filter((v) => !pinnedViews.has(v.id))
      .map((v) => [v.id, v.name || 'Untitled view']);
  const database = type === 'database';
  return pages
    .filter(
      (p) =>
        p.isDatabase === database && !p.isTemplate && !pinnedPages.has(p.id),
    )
    .map((p): [string, string] => [p.id, p.title.trim() || 'Untitled'])
    .sort((a, b) => a[1].localeCompare(b[1]))
    .slice(0, 500);
}

/** The words for a list with nothing to pick. */
function nothing(type: SidebarPartType): string {
  if (type === 'tasks')
    return 'This project has no saved task view left to add. Save one from the Tasks view first.';
  return type === 'database'
    ? 'This project has no database left to add.'
    : 'This project has no page left to add.';
}

/** The fields that ask what the part points at, and how to read them. */
function targetFields(
  question: AddPartQuestion,
  problem: HTMLElement,
): {
  fields: HTMLElement[];
  read: () => PartTarget | undefined;
  focusFirst: HTMLElement | undefined;
  canAdd: boolean;
} {
  const { type } = question;
  const fields: HTMLElement[] = [];
  let read: () => PartTarget | undefined = () => undefined;
  let focusFirst: HTMLElement | undefined;
  let canAdd = true;

  if (type === 'search') {
    const made = searchFields(question);
    return { ...made, focusFirst: made.first, canAdd: true };
  }
  if (type === 'link') {
    const name = el('input', {
      type: 'text',
      className: 'field',
      maxLength: 100,
    });
    const address = el('input', {
      type: 'url',
      className: 'field',
      placeholder: 'https://…',
    });
    fields.push(
      el(
        'label',
        { className: 'dialog-field' },
        el('span', { textContent: 'Title' }),
        name,
      ),
      el(
        'label',
        { className: 'dialog-field' },
        el('span', { textContent: 'Address' }),
        address,
      ),
    );
    focusFirst = name;
    read = () => {
      const url = WebUrl.safeParse(address.value.trim());
      if (!name.value.trim() || !url.success) {
        problem.textContent =
          'Give the link a title and a web address that starts with https:// or http://.';
        problem.hidden = false;
        (name.value.trim() ? address : name).focus();
        return undefined;
      }
      return { url: url.data, title: name.value.trim() };
    };
  } else {
    const choices = candidates(question);
    canAdd = choices.length > 0;
    if (!canAdd) fields.push(el('p', { textContent: nothing(type) }));
    else {
      const picker = createPicker({
        className: 'field',
        label: type === 'tasks' ? 'Task view' : 'Page',
        filterLabel: 'Find…',
        choices: choices.map(([value, text]) => ({ value, text })),
        value: choices[0]?.[0] ?? '',
      });
      fields.push(
        el(
          'label',
          { className: 'dialog-field' },
          el('span', {
            textContent: type === 'tasks' ? 'Task view' : 'Page',
          }),
          picker,
        ),
      );
      focusFirst = picker;
      read = () =>
        type === 'tasks' ? { savedView: picker.value } : { page: picker.value };
    }
  }
  return { fields, read, focusFirst, canAdd };
}

/**
 * Asks what a part points at. Resolves with it, or undefined when cancelled;
 * the keyboard goes back to the opener either way.
 */
export function askPartTarget(
  question: AddPartQuestion,
): Promise<PartTarget | undefined> {
  const { type, opener } = question;
  const title = el('h2', {
    className: 'dialog-title',
    textContent: question.initial
      ? 'Edit the search'
      : (HEADINGS[type] ?? 'Add to the sidebar'),
  });
  title.id = 'add-part-title';
  const problem = el('p', { className: 'field-problem' });
  problem.setAttribute('role', 'alert');
  problem.hidden = true;
  const { fields, read, focusFirst, canAdd } = targetFields(question, problem);

  const cancel = button('Cancel', () => close(undefined));
  const confirm = button(question.initial ? 'Save' : 'Add', () => {
    if (!question.initial && question.parts.length >= MAX_SIDEBAR_PARTS) {
      problem.textContent = `A sidebar holds at most ${MAX_SIDEBAR_PARTS} parts.`;
      problem.hidden = false;
      return;
    }
    const target = read();
    if (target) close(target);
  });
  confirm.className = 'primary';
  if (!canAdd) confirm.setAttribute('aria-disabled', 'true');
  const backdrop = modalDialog(
    title.id,
    title,
    ...fields,
    problem,
    el('div', { className: 'dialog-actions' }, cancel, confirm),
  );
  backdrop.addEventListener('submit', (event) => event.preventDefault());

  let settle: (target: PartTarget | undefined) => void = () => {};
  function close(target: PartTarget | undefined): void {
    setOthersInert(backdrop, false);
    backdrop.remove();
    if (opener.isConnected) opener.focus();
    settle(target);
  }
  backdrop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      confirm.click();
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(undefined);
  });
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close(undefined);
  });
  document.body.append(backdrop);
  backdrop.hidden = false;
  setOthersInert(backdrop, true);
  (focusFirst ?? cancel).focus();
  return new Promise((resolve) => {
    settle = resolve;
  });
}

/** What Add to sidebar needs to know to turn a choice into a change. */
export interface AddContext {
  /** The project, as it is now; asked again after the question. */
  project(): Project | undefined;
  pages(): readonly Page[];
  /** The project's saved task views, loaded when a task view is added. */
  views(): Promise<readonly SavedView[]>;
  /** Where the keyboard goes back to. */
  opener: HTMLElement;
}

/**
 * The change that adding `choice` makes: asks what a part that points at
 * something should point at. A sentence when there is nothing to do (the
 * sidebar has that part), and undefined when the question was cancelled.
 */
export async function addRequest(
  choice: AddChoice,
  context: AddContext,
): Promise<SidebarChange | string | undefined> {
  const project = context.project();
  if (!project) return undefined;
  const parts = sidebarParts(project);
  if (!choice.needsTarget) {
    const existing = parts.find((p) => p.type === choice.type);
    if (!existing) return { action: 'add', type: choice.type };
    return existing.hidden
      ? { action: 'show', part: existing.id }
      : 'The sidebar has that part already.';
  }
  const views = choice.type === 'tasks' ? await context.views() : [];
  if (choice.type === 'search') {
    const target = await askPartTarget({
      type: 'search',
      pages: [],
      views: [],
      parts,
      opener: context.opener,
    });
    if (!target || context.project()?.id !== project.id) return undefined;
    return { action: 'add', type: 'search', ...target };
  }
  const target = await askPartTarget({
    type: choice.type,
    pages: context.pages().filter((p) => p.projectId === project.id),
    views: views.filter(
      (v) => v.projectId === null || v.projectId === project.id,
    ),
    parts: sidebarParts(context.project() ?? project),
    opener: context.opener,
  });
  // Another project chosen while the question was open: nothing to add here.
  if (!target || context.project()?.id !== project.id) return undefined;
  return { action: 'add', type: choice.type, ...target };
}
