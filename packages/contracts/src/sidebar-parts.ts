import { z } from 'zod';
import { WebUrl } from './links.ts';

/*
 * A project's sidebar is built from parts (#1218): sections and rows the
 * project turns on, in its own order. A game, a board game, a book and a
 * piece of software need different ones, so each project keeps a list.
 */

/** Most parts one project's sidebar can hold. */
export const MAX_SIDEBAR_PARTS = 40;

/** What kinds of part a sidebar can hold. */
export const SIDEBAR_PART_TYPES = [
  'agents',
  'code',
  'favourites',
  'pages',
  'database',
  'page',
  'tasks',
  'link',
] as const;
export type SidebarPartType = (typeof SIDEBAR_PART_TYPES)[number];

/** The words the app and the assistant use for each kind of part. */
export const SIDEBAR_PART_NAMES: Readonly<Record<SidebarPartType, string>> = {
  agents: 'Agents',
  code: 'Code',
  favourites: 'Favourites',
  pages: 'Pages',
  database: 'Database',
  page: 'Page',
  tasks: 'Task view',
  link: 'Link',
};

/** The parts a project has once, whatever their id. */
export const BUILT_IN: ReadonlySet<string> = new Set([
  'agents',
  'code',
  'favourites',
  'pages',
]);

/** A part's own id: stable, unique within its project. */
export const SidebarPartId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

const Shared = {
  id: SidebarPartId,
  /** Hidden parts stay in the list, so showing one again keeps its place. */
  hidden: z.boolean(),
};

/**
 * One part of a sidebar. The first four are built in and a project has each
 * once; the others point at something: a database or page of the project
 * (pinned as a part, such as Rulebook or Cards), a saved task view, a link.
 */
export const SidebarPart = z.discriminatedUnion('type', [
  z.object({ ...Shared, type: z.literal('agents') }),
  z.object({ ...Shared, type: z.literal('code') }),
  z.object({ ...Shared, type: z.literal('favourites') }),
  z.object({ ...Shared, type: z.literal('pages') }),
  z.object({ ...Shared, type: z.literal('database'), pageId: z.uuid() }),
  z.object({ ...Shared, type: z.literal('page'), pageId: z.uuid() }),
  z.object({ ...Shared, type: z.literal('tasks'), savedViewId: z.uuid() }),
  z.object({
    ...Shared,
    type: z.literal('link'),
    url: WebUrl,
    title: z.string().trim().min(1).max(100),
  }),
]);
export type SidebarPart = z.infer<typeof SidebarPart>;

/** The parts a project that never chose any has: what every project had. */
export const DEFAULT_SIDEBAR_PARTS: readonly SidebarPart[] = [
  { id: 'favourites', type: 'favourites', hidden: false },
  { id: 'pages', type: 'pages', hidden: false },
];

/** What a new project starts from. */
export const PROJECT_KINDS = [
  'software',
  'game',
  'board-game',
  'writing',
  'research',
  'empty',
] as const;
export const ProjectKind = z.enum(PROJECT_KINDS);
export type ProjectKind = z.infer<typeof ProjectKind>;

/** A kind's name and what it sets up, in the words the app shows. */
export const PROJECT_KIND_INFO: Readonly<
  Record<
    ProjectKind,
    { name: string; summary: string; parts: readonly SidebarPartType[] }
  >
> = {
  software: {
    name: 'Software',
    summary: 'Agents, the code, Favourites and Pages.',
    parts: ['agents', 'code', 'favourites', 'pages'],
  },
  game: {
    name: 'Game',
    summary: 'Agents, Favourites and Pages for design notes and playtests.',
    parts: ['agents', 'favourites', 'pages'],
  },
  'board-game': {
    name: 'Board game',
    summary: 'Favourites and Pages for rules, cards and playtests.',
    parts: ['favourites', 'pages'],
  },
  writing: {
    name: 'Writing',
    summary: 'Pages first, with Favourites below.',
    parts: ['pages', 'favourites'],
  },
  research: {
    name: 'Research',
    summary: 'Agents to dig, with Favourites and Pages for what they find.',
    parts: ['agents', 'favourites', 'pages'],
  },
  empty: {
    name: 'Empty',
    summary: 'Only Pages. Add the rest when you need it.',
    parts: ['pages'],
  },
};

/** The parts a new project of `kind` starts with, in order. */
export function partsForKind(kind: ProjectKind): SidebarPart[] {
  return PROJECT_KIND_INFO[kind].parts.map((type) => ({
    id: type,
    type,
    hidden: false,
  })) as SidebarPart[];
}

/** A part's name as the sidebar shows it, for lists and tooltips. */
export function partTitle(part: SidebarPart): string {
  return part.type === 'link' ? part.title : SIDEBAR_PART_NAMES[part.type];
}

/**
 * Takes the parts out of stored or sent data one by one: an entry a later
 * version wrote that this one can't read, or whose id repeats, is skipped
 * rather than failing the whole list.
 */
export function readSidebarParts(stored: unknown): SidebarPart[] {
  if (!Array.isArray(stored)) return [];
  const parts: SidebarPart[] = [];
  const ids = new Set<string>();
  const builtIns = new Set<string>();
  for (const entry of stored.slice(0, MAX_SIDEBAR_PARTS * 2)) {
    const parsed = SidebarPart.safeParse(entry);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    const { type } = parsed.data;
    // A built-in part is there once.
    if (BUILT_IN.has(type)) {
      if (builtIns.has(type)) continue;
      builtIns.add(type);
    }
    ids.add(parsed.data.id);
    parts.push(parsed.data);
    if (parts.length === MAX_SIDEBAR_PARTS) break;
  }
  return parts;
}
