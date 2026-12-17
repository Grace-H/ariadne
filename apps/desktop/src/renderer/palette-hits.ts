import {
  type MailSearchHit,
  type MeaningHit,
  type Page,
  type PageSearchHit,
  type SiteSuggestion,
  TASK_SEARCH_HITS,
  type TaskSearchHit,
  type EventSearchHit,
  type TaskStatus,
} from '@ariadne/contracts';
import { shortUrl } from './browser/site-menu.ts';
import { rankCommands, type CommandMatch } from './commands/rank.ts';
import { keyLabel, type Command } from './commands/registry.ts';
import { subjectLine } from './mail/sender.ts';

/**
 * One row in the palette: a page, a task with its key, a command, a tab open
 * in the browser, a site from the browser's bookmarks or history, a message
 * in the inbox, a calendar event, a chat conversation, an agent run, or a line inside a file of
 * a project's linked folders.
 */
export interface PaletteHit {
  kind:
    | 'page'
    | 'task'
    | 'command'
    | 'tab'
    | 'site'
    | 'event'
    | 'mail'
    | 'chat'
    | 'run'
    | 'file';
  id: string;
  title: string;
  /** The title with its matched words marked by the host, when any matched. */
  titleMatch?: string;
  place?: string | undefined;
  /** Matched text with markers from the host, for pages. */
  snippet: string;
  /** The task's key, such as `T-3`. */
  key?: string;
  /** A task's status, drawn as its mark at the row's start. */
  status?: TaskStatus;
  /**
   * When it last changed, was sent or starts (ISO), said at the row's
   * end; none where no date is known.
   */
  date?: string;
  /** A command whose title starts as typed: the top result. */
  best?: boolean;
  /** Found by meaning rather than by the words typed. */
  related?: boolean;
  /** A command's key, such as `Ctrl D`. */
  shortcut?: string;
  /** A site's or open tab's address; the profile a site was last visited in. */
  url?: string;
  profile?: string;
  otherTab?: { windowId: number; id: string };
  event?: EventSearchHit;
  /** A file's path, for a line found inside it. */
  path?: string;
  /** The message a conversation opens at: the one its words matched in. */
  messageId?: number;
  /**
   * Said after the title: Tab for an open tab, Bookmark or Visited for a site, Mail for a
   * message, Chat for a conversation, Run for an agent run, In files for a
   * line inside a file.
   */
  tag?: string;
  /**
   * The heading it is listed under, before anything is typed: Recent or
   * Suggested. Search results have none.
   */
  section?: string;
}

/** Most bookmarks and visited pages the palette lists for one search. */
export const MAX_SITE_HITS = 5;

/** A bookmark or visited page as a palette row. */
export const siteHit = (site: SiteSuggestion): PaletteHit => ({
  kind: 'site',
  id: site.url,
  title: site.title || shortUrl(site.url),
  snippet: shortUrl(site.url),
  url: site.url,
  tag: site.bookmarked ? 'Bookmark' : 'Visited',
  ...(site.profile ? { profile: site.profile } : {}),
});

/** Said after a message's subject in the palette. */
export const MAIL_TAG = 'Mail';

/** Most messages the palette lists for one search. */
export const MAX_MAIL_HITS = 5;

export const mailHit = (hit: MailSearchHit): PaletteHit => ({
  kind: 'mail',
  id: String(hit.id),
  title: subjectLine(hit.subject),
  snippet: hit.snippet,
  place: hit.place ?? 'Inbox',
  tag: MAIL_TAG,
  date: hit.date,
});

export const pageHit = (hit: PageSearchHit): PaletteHit => ({
  kind: 'page',
  place: hit.place,
  id: hit.id,
  title: hit.title,
  snippet: hit.snippet,
  ...(hit.titleMatch ? { titleMatch: hit.titleMatch } : {}),
  // An archived page is found like any other, marked (#1226).
  ...(hit.archived ? { tag: 'Archived' } : {}),
});

export const taskHit = (task: TaskSearchHit): PaletteHit => ({
  kind: 'task',
  place: task.place,
  id: task.id,
  title: task.title,
  ...(task.titleMatch ? { titleMatch: task.titleMatch } : {}),
  snippet: '',
  key: task.key,
  status: task.status,
  date: task.updatedAt,
});

/** Most tasks the palette lists for one search; the host finds them. */
export const MAX_TASK_HITS = TASK_SEARCH_HITS;

/** Most rows the palette shows for one search. */
export const MAX_HITS = 20;

/**
 * Adds what the host found by meaning after the word matches, leaving out
 * anything already listed, up to `most` rows.
 */
export function withMeaningHits(
  hits: readonly PaletteHit[],
  meaning: readonly MeaningHit[],
  most = MAX_HITS,
): PaletteHit[] {
  const listed = new Set(hits.map((hit) => `${hit.kind}:${hit.id}`));
  const related: PaletteHit[] = meaning
    .filter((hit) => !listed.has(`${hit.kind}:${hit.id}`))
    .map((hit) => ({
      kind: hit.kind,
      place: hit.place,
      id: hit.id,
      title: hit.title,
      snippet: hit.snippet,
      ...(hit.kind === 'task' ? { key: hit.key } : {}),
      related: true,
    }));
  // Lines inside files don't count, so they never push related rows out.
  const files = hits.filter((hit) => hit.kind === 'file').length;
  return [...hits, ...related].slice(0, Math.max(most + files, hits.length));
}

/** Whether a query is worth a search by meaning: not a key or a fragment. */
export function wantsMeaning(query: string): boolean {
  const text = query.trim();
  return (
    text.length >= 3 &&
    !/^t-?\d+$/i.test(text) &&
    commandQuery(query) === undefined
  );
}

/** The text after a leading `>`, which asks for commands only. */
export function commandQuery(query: string): string | undefined {
  const text = query.trimStart();
  return text.startsWith('>') ? text.slice(1) : undefined;
}

export const commandHit = (command: Command, mac: boolean): PaletteHit => ({
  kind: 'command',
  id: command.id,
  title: command.title,
  snippet: '',
  ...(command.key
    ? { shortcut: keyLabel(command.key, mac) }
    : command.letter
      ? { shortcut: command.letter.toUpperCase() }
      : {}),
});

/** Every command that matches `text`, for a query after `>`. */
export function commandHits(
  text: string,
  commands: readonly Command[],
  mac: boolean,
): PaletteHit[] {
  return rankCommands(text, commands).map(({ command }) =>
    commandHit(command, mac),
  );
}

/** Most commands listed with the search results, before and after them. */
export const MAX_COMMAND_HITS = 3;

/**
 * Adds commands to what search `found`: those whose title starts with the
 * text before it (typing "new task" then Enter makes a task), those that
 * match by word after it. A single letter lists none.
 */
export function withCommandHits(
  query: string,
  commands: readonly Command[],
  found: readonly PaletteHit[],
  mac: boolean,
): PaletteHit[] {
  if (query.trim().length < 2) return [...found];
  const ranked = rankCommands(query, commands);
  const hits = (match: CommandMatch) =>
    ranked
      .filter((entry) => entry.match === match)
      .slice(0, MAX_COMMAND_HITS)
      .map(({ command }) => commandHit(command, mac));
  const best = hits('title').map((hit) => ({ ...hit, best: true }));
  return [...best, ...found, ...hits('words')];
}

/** What the palette shows before anything is typed: recently edited pages. */
export function recentPages(pages: Page[], count = 8): PaletteHit[] {
  return [...pages]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, count)
    .map((page) => ({
      ...pageHit({ id: page.id, title: page.title, snippet: '' }),
      date: page.updatedAt,
    }));
}
