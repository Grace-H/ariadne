import { WebUrl } from './links.ts';
import type { Page } from './pages.ts';
import type { SavedView } from './saved-views.ts';
import {
  BUILT_IN,
  MAX_SEARCH_PART_WORDS,
  SearchPartKind,
  SearchSince,
  suggestSearchTitle,
  DEFAULT_SIDEBAR_PARTS,
  MAX_SIDEBAR_PARTS,
  PROJECT_KIND_INFO,
  partsForKind,
  partTitle,
  SIDEBAR_PART_TYPES,
  type ProjectKind,
  type SidebarPart,
  type SidebarPartType,
} from './sidebar-parts.ts';

/*
 * The changes a sidebar's parts can take (#1218, #1220): add, remove, hide,
 * show, move, start again from a kind, reset. The sidebar's edit mode, the
 * settings and the assistant's tool all make a change here, so they can't
 * disagree about what a change does. Nothing is saved here.
 */

export const SIDEBAR_ACTIONS = [
  'add',
  'remove',
  'hide',
  'show',
  'move',
  'use_kind',
  'reset',
  'edit',
] as const;
export type SidebarAction = (typeof SIDEBAR_ACTIONS)[number];

/** One change to a list of parts, as the tool is called with it. */
export interface SidebarChange {
  action: SidebarAction;
  /** The part's id, or the name of a built-in part such as `agents`. */
  part?: string | undefined;
  /** For `add`: the kind of part. */
  type?: SidebarPartType | undefined;
  page?: string | undefined;
  savedView?: string | undefined;
  url?: string | undefined;
  title?: string | undefined;
  /** For `move` and `add`: the place among the parts, from 0. */
  index?: number | undefined;
  kind?: ProjectKind | undefined;
  /** For a search part: what it looks for, and in what. */
  words?: string | undefined;
  searchKind?: SearchPartKind | undefined;
  since?: SearchSince | undefined;
}

/** What a change did: the new list and a sentence for the user's question. */
export type SidebarResult =
  { parts: SidebarPart[]; summary: string } | { error: string };

/** Everything a change needs to know about the workspace. */
export interface SidebarFacts {
  /** The pages of the project, by id. */
  pages: ReadonlyMap<string, Page>;
  savedViews: ReadonlyMap<string, SavedView>;
}

/** A part by its id, or by the name of a built-in kind. */
function findPart(
  parts: readonly SidebarPart[],
  ref: string | undefined,
): SidebarPart | undefined {
  if (ref === undefined) return undefined;
  const wanted = ref.trim().toLowerCase();
  return (
    parts.find((part) => part.id === wanted) ??
    parts.find((part) => BUILT_IN.has(part.type) && part.type === wanted)
  );
}

function freshId(base: string, parts: readonly SidebarPart[]): string {
  const taken = new Set(parts.map((part) => part.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** A page or database of the project, pinned as a part. */
function pagePart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
  facts: SidebarFacts,
): SidebarPart | string {
  const page =
    change.page === undefined ? undefined : facts.pages.get(change.page);
  if (!page)
    return 'Give the id of a page of this project as page (list_pages shows them).';
  if (parts.some((p) => 'pageId' in p && p.pageId === page.id))
    return 'The sidebar already has that page as a part.';
  return {
    id: freshId(`page-${page.id.slice(0, 8)}`, parts),
    type: page.isDatabase ? 'database' : 'page',
    hidden: false,
    pageId: page.id,
  };
}

/** A saved task view of the project, pinned as a part. */
function viewPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
  facts: SidebarFacts,
): SidebarPart | string {
  const view =
    change.savedView === undefined
      ? undefined
      : facts.savedViews.get(change.savedView);
  if (!view)
    return 'Give the id of a saved task view of this project as saved_view.';
  if (parts.some((p) => 'savedViewId' in p && p.savedViewId === view.id))
    return 'The sidebar already has that task view as a part.';
  return {
    id: freshId(`view-${view.id.slice(0, 8)}`, parts),
    type: 'tasks',
    hidden: false,
    savedViewId: view.id,
  };
}

/** A link to a web address. */
function linkPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
): SidebarPart | string {
  const url = WebUrl.safeParse(change.url);
  const title = change.title?.trim();
  if (!url.success || !title)
    return 'A link part needs a web address as url and a short title.';
  return {
    id: freshId('link', parts),
    type: 'link',
    hidden: false,
    url: url.data,
    title: title.slice(0, 100),
  };
}

/** A smart section: a search of the project's pages or tasks. */
function searchPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
): Extract<SidebarPart, { type: 'search' }> | string {
  const kind = SearchPartKind.safeParse(change.searchKind ?? 'page');
  const since = SearchSince.safeParse(change.since ?? 'any');
  const words = (change.words ?? '').trim();
  if (!kind.success || !since.success)
    return 'search_kind is page or task, and since is any, today, week or month.';
  if (words.length > MAX_SEARCH_PART_WORDS)
    return `The words to search for are at most ${MAX_SEARCH_PART_WORDS} characters.`;
  const search = { kind: kind.data, words, since: since.data };
  return {
    id: freshId('search', parts),
    type: 'search',
    hidden: false,
    title: (change.title?.trim() || suggestSearchTitle(search)).slice(0, 100),
    ...search,
  };
}

/** The part an `add` makes, or what is wrong with the call. */
function newPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
  facts: SidebarFacts,
): SidebarPart | string {
  const { type } = change;
  if (type === undefined)
    return `Say which part to add: ${SIDEBAR_PART_TYPES.join(', ')}.`;
  if (BUILT_IN.has(type)) {
    if (parts.some((part) => part.type === type))
      return `The sidebar already has a ${type} part. Use show to bring it back if it is hidden.`;
    return { id: type, type, hidden: false } as SidebarPart;
  }
  if (type === 'page' || type === 'database')
    return pagePart(change, parts, facts);
  if (type === 'tasks') return viewPart(change, parts, facts);
  if (type === 'search') return searchPart(change, parts);
  return linkPart(change, parts);
}

const name = (part: SidebarPart) => `${partTitle(part)}`;

/** The actions that replace every part: a kind to start from, or the usual two. */
function wholeList(change: SidebarChange): SidebarResult {
  if (change.action === 'reset')
    return {
      parts: [...DEFAULT_SIDEBAR_PARTS],
      summary: 'Put the sidebar back to Favourites and Pages.',
    };
  if (!change.kind) return { error: 'Say which kind to start from.' };
  const { name: kind, parts } = PROJECT_KIND_INFO[change.kind];
  return {
    parts: partsForKind(change.kind),
    summary: `Start the sidebar again from ${kind} (${parts.join(', ')}).`,
  };
}

function addPart(
  parts: readonly SidebarPart[],
  change: SidebarChange,
  facts: SidebarFacts,
): SidebarResult {
  if (parts.length >= MAX_SIDEBAR_PARTS)
    return { error: `A sidebar holds at most ${MAX_SIDEBAR_PARTS} parts.` };
  const made = newPart(change, parts, facts);
  if (typeof made === 'string') return { error: made };
  const at = Math.min(Math.max(change.index ?? parts.length, 0), parts.length);
  const list = [...parts];
  list.splice(at, 0, made);
  const place = at === parts.length ? '' : ` at place ${at + 1}`;
  return {
    parts: list,
    summary: `Add ${name(made)} to the sidebar${place}.`,
  };
}

/** Applies `change` to `parts`; nothing is saved here. */
export function changeParts(
  parts: readonly SidebarPart[],
  change: SidebarChange,
  facts: SidebarFacts,
): SidebarResult {
  const { action } = change;
  if (action === 'use_kind' || action === 'reset') return wholeList(change);
  if (action === 'add') return addPart(parts, change, facts);
  const found = findPart(parts, change.part);
  if (!found)
    return {
      error: `No part “${change.part ?? ''}” in this sidebar. read_project_sidebar lists its parts.`,
    };
  return changeOne(parts, found, change);
}

/** Changes what a smart section looks for, or its title. */
function editSearch(
  parts: readonly SidebarPart[],
  found: SidebarPart,
  change: SidebarChange,
): SidebarResult {
  if (found.type !== 'search')
    return { error: `${name(found)} has nothing to edit; only searches do.` };
  const made = searchPart(
    {
      ...change,
      words: change.words ?? found.words,
      searchKind: change.searchKind ?? found.kind,
      since: change.since ?? found.since,
      // A new search that gave no title is named afresh, an old title stays.
      title:
        change.title ??
        (change.words === undefined &&
        change.searchKind === undefined &&
        change.since === undefined
          ? found.title
          : undefined),
    },
    parts.filter((part) => part.id !== found.id),
  );
  if (typeof made === 'string') return { error: made };
  const edited = { ...made, id: found.id, hidden: found.hidden };
  return {
    parts: parts.map((part) => (part.id === found.id ? edited : part)),
    summary: `Update the search “${edited.title}” in the sidebar.`,
  };
}

/** An action on the one part it names: remove, hide, show, move or edit. */
function changeOne(
  parts: readonly SidebarPart[],
  found: SidebarPart,
  change: SidebarChange,
): SidebarResult {
  const { action } = change;
  if (action === 'edit') return editSearch(parts, found, change);
  if (action === 'remove')
    return {
      parts: parts.filter((part) => part.id !== found.id),
      summary: `Remove ${name(found)} from the sidebar.`,
    };
  if (action === 'hide' || action === 'show') {
    const hidden = action === 'hide';
    if (found.hidden === hidden)
      return {
        error: `${name(found)} is already ${hidden ? 'hidden' : 'shown'}.`,
      };
    return {
      parts: parts.map((part) =>
        part.id === found.id ? { ...part, hidden } : part,
      ),
      summary: `${hidden ? 'Hide' : 'Show'} ${name(found)} in the sidebar.`,
    };
  }
  // move
  if (change.index === undefined)
    return { error: 'Give the place to move it to as index.' };
  const rest = parts.filter((part) => part.id !== found.id);
  const at = Math.min(Math.max(change.index, 0), rest.length);
  rest.splice(at, 0, found);
  return {
    parts: rest,
    summary: `Move ${name(found)} to place ${at + 1} in the sidebar.`,
  };
}
