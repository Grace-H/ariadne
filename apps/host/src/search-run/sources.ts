import type {
  EventSearchHit,
  HostSearchKind,
  SearchSpan,
  SearchRunResult,
} from '@ariadne/contracts';
import type { BrowserSites } from '../browser/history-rpc.ts';
import { suggestSites } from '../browser/history-rpc.ts';
import type { CalendarStore } from '../calendars/store.ts';
import type { ConversationFinder } from '../conversations/mcp.ts';
import type { MailAgent } from '../mail/agent.ts';
import type { PageStore } from '../pages.ts';
import type { RunFinder } from '../runs/mcp.ts';
import type { TaskStore } from '../tasks/store.ts';

/** What one source is asked: the words in the search grammar, and where. */
export interface SourceQuery extends SearchSpan {
  /** Words, `"phrases"`, `-words` and `in:title`, as `searchText` writes them. */
  text: string;
  /** Only this project's items; undefined searches them all. */
  projectId?: string | undefined;
}

/** The hit one kind answers with. */
export type KindHit<K extends HostSearchKind> = NonNullable<
  SearchRunResult[K]
>['hits'][number];

/** The hits listed, from `from` up to `to`; the rest are only counted. */
interface Shown {
  from: number;
  to: number;
}

/**
 * One kind's search: up to `limit` hits for `query`, best first. Only those
 * `shown` are listed; the rest are counted, so a source may leave
 * out what only a listed hit needs (a run's snippet, where an item lives).
 */
type Source<K extends HostSearchKind> = (
  query: SourceQuery,
  limit: number,
  shown: Shown,
) => KindHit<K>[] | Promise<KindHit<K>[]>;

/** The search of each kind this host or agent can reach. */
export type SearchSources = { [K in HostSearchKind]?: Source<K> };

/**
 * Where each kind's items are kept. Each is optional, since a chat or a
 * test may lack some: their kinds are then not searched.
 */
export interface SearchStores {
  pages?: Pick<PageStore, 'search'> | undefined;
  tasks?: Pick<TaskStore, 'search'> | undefined;
  conversations?: ConversationFinder | undefined;
  runs?: Pick<RunFinder, 'search'> | undefined;
  mail?: Pick<MailAgent, 'search'> | undefined;
  calendars?: Pick<CalendarStore, 'search'> | undefined;
  sites?: Pick<BrowserSites, 'bookmarks' | 'history'> | undefined;
}

/**
 * Each kind's search over `stores`, all reading the same grammar. Agents
 * (`shownOnly`) find events of shown calendars only, as their calendar
 * tools do; the search window finds every calendar's.
 */
export function searchSources(
  stores: SearchStores,
  { shownOnly = false }: { shownOnly?: boolean } = {},
): SearchSources {
  const { pages, tasks, conversations, runs, mail, calendars, sites } = stores;
  const span = ({ after, before }: SearchSpan): SearchSpan => ({
    ...(after === undefined ? {} : { after }),
    ...(before === undefined ? {} : { before }),
  });
  const project = ({ projectId }: SourceQuery) =>
    projectId === undefined ? {} : { projectId };
  return {
    ...(pages && {
      page: (query, limit, shown) =>
        pages.search(query.text, {
          limit,
          shown: shown.to,
          ...span(query),
          ...project(query),
        }),
    }),
    ...(tasks && {
      task: (query, limit, shown) =>
        tasks.search(query.text, {
          limit,
          shown: shown.to,
          ...span(query),
          ...project(query),
        }),
    }),
    ...(conversations && {
      chat: (query, limit, shown) =>
        conversations.search({
          query: query.text,
          limit,
          shown: shown.to,
          ...span(query),
          ...project(query),
        }),
    }),
    ...(runs && {
      run: (query, limit, shown) =>
        runs.search({
          query: query.text,
          limit,
          snippets: shown,
          ...span(query),
          ...project(query),
        }),
    }),
    ...(mail && {
      mail: (query, limit) =>
        mail.search({ query: query.text, limit, ...span(query) }),
    }),
    ...(calendars && {
      event: (query, limit): Promise<EventSearchHit[]> =>
        calendars.search(
          { query: query.text, limit, ...span(query) },
          { shownOnly },
        ),
    }),
    ...(sites && {
      web: (query, limit) =>
        suggestSites(sites, { query: query.text, limit, ...span(query) }),
    }),
  };
}
