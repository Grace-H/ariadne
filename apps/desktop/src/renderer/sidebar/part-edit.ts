/**
 * What the edit mode and Settings show about the sidebar's parts (#1220):
 * each part's icon and what it points at, and the choices of the Add to
 * sidebar menu. The changes themselves are `changeParts`, which the
 * assistant's tool uses too.
 */
import {
  PROJECT_KIND_INFO,
  PROJECT_KINDS,
  partTitle,
  SIDEBAR_PART_NAMES,
  type Page,
  type Project,
  type ProjectKind,
  type SavedView,
  type SidebarFacts,
  type SidebarPart,
  type SidebarPartType,
} from '@ariadne/contracts';
import type { IconName } from '../icons.ts';

/** The icon of each kind of part. */
export const PART_ICONS: Readonly<Record<SidebarPartType, IconName>> = {
  agents: 'agents',
  code: 'repository',
  favourites: 'star',
  pages: 'pages',
  database: 'database',
  page: 'pages',
  tasks: 'tasks',
  link: 'link',
  search: 'search',
};

/** What a pinned part points at, in words; nothing for the built-in ones. */
export function partDetail(
  part: SidebarPart,
  pages: ReadonlyMap<string, Page>,
  views: readonly SavedView[] | undefined,
): string {
  switch (part.type) {
    case 'page':
    case 'database':
      return pages.get(part.pageId)?.title.trim() || 'Page not found';
    case 'tasks':
      return (
        views?.find((view) => view.id === part.savedViewId)?.name ??
        (views ? 'Task view not found' : '')
      );
    case 'link':
      return part.url;
    case 'search':
      return `${part.kind === 'page' ? 'Pages' : 'Tasks'}${part.words ? ` about “${part.words}”` : ''}`;
    default:
      return '';
  }
}

/** The name a part has in a list: a pinned part is named by what it points at. */
export function partLabel(
  part: SidebarPart,
  pages: ReadonlyMap<string, Page>,
  views: readonly SavedView[] | undefined,
): string {
  const detail = partDetail(part, pages, views);
  return part.type === 'page' ||
    part.type === 'database' ||
    part.type === 'tasks'
    ? detail || partTitle(part)
    : partTitle(part);
}

/** The pages and saved views of `project`, for a change that points at one. */
export function factsFor(
  project: Project,
  pages: readonly Page[],
  views: readonly SavedView[],
): SidebarFacts {
  return {
    pages: new Map(
      pages.filter((p) => p.projectId === project.id).map((p) => [p.id, p]),
    ),
    savedViews: new Map(
      views
        .filter((v) => v.projectId === null || v.projectId === project.id)
        .map((v) => [v.id, v]),
    ),
  };
}

/** One entry of the Add to sidebar menu. */
export interface AddChoice {
  label: string;
  type: SidebarPartType;
  /** A built-in part the sidebar has already. */
  added: boolean;
  /** Needs a page, a view or an address before it can be added. */
  needsTarget: boolean;
  separator?: boolean;
  group?: string;
}

/** Every kind of part, the built-in ones first; those the sidebar has say so. */
export function addChoices(parts: readonly SidebarPart[]): AddChoice[] {
  const has = (type: SidebarPartType) => parts.some((p) => p.type === type);
  const choices: AddChoice[] = [];
  for (const type of ['agents', 'code', 'favourites', 'pages'] as const)
    choices.push({
      label: has(type)
        ? `${SIDEBAR_PART_NAMES[type]} (added)`
        : SIDEBAR_PART_NAMES[type],
      type,
      added: has(type),
      needsTarget: false,
    });
  const pinned = [
    ['page', 'Page…'],
    ['database', 'Database…'],
    ['tasks', 'Task view…'],
    ['link', 'Link…'],
    ['search', 'Search…'],
  ] as const;
  pinned.forEach(([type, label], index) =>
    choices.push({
      label,
      type,
      added: false,
      needsTarget: true,
      ...(index === 0 ? { separator: true } : {}),
    }),
  );
  return choices;
}

/** The kinds a sidebar can start again from, for the Reset menu. */
export function kindChoices(): { kind: ProjectKind; label: string }[] {
  return PROJECT_KINDS.map((kind) => ({
    kind,
    label: PROJECT_KIND_INFO[kind].name,
  }));
}
