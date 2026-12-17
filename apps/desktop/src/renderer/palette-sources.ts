import {
  daySpan,
  HOST_SEARCH_KINDS,
  HostSearchKind,
  MAX_NARROWED_HITS,
  MAX_SEARCH_TOTAL,
  type ConversationSearchHit,
  type EventSearchHit,
  type RunSearchHit,
  type SearchRunKinds,
  type SearchRunResult,
  type SearchSpan,
} from '@ariadne/contracts';
import { whenText } from './calendars/event-facts.ts';
import type { AriadneBridge } from '../ipc.ts';
import {
  mailHit,
  MAX_HITS,
  MAX_MAIL_HITS,
  MAX_SITE_HITS,
  MAX_TASK_HITS,
  pageHit,
  siteHit,
  taskHit,
  type PaletteHit,
} from './palette-hits.ts';
import type { SearchAnswer } from './palette.ts';
import type { HitTotals } from './search-window/kinds.ts';
import type { FilteredQuery } from './search-filters/filter-bar.ts';
import { hasKindBound } from './search-filters/filter-words.ts';
import {
  searchedKinds,
  searchQueryOf,
  type SearchFilters,
} from '@ariadne/database';

/** Most conversations the palette lists for one search of every kind. */
const MAX_CHAT_HITS = 5;

/** Said after a conversation's title in the palette. */
export const CHAT_TAG = 'Chat';

/** A chat conversation as a palette row. */
const chatHit = (hit: ConversationSearchHit): PaletteHit => ({
  kind: 'chat',
  place: hit.place,
  id: hit.id,
  title: hit.title,
  snippet: hit.snippet,
  tag: CHAT_TAG,
  ...(hit.messageId === null ? {} : { messageId: hit.messageId }),
});

const MAX_EVENT_HITS = 5;

const eventHit = (event: EventSearchHit): PaletteHit => ({
  kind: 'event',
  id: `${event.calendarId}/${event.id}`,
  event,
  title: event.title || 'Busy',
  snippet: [whenText(event), event.location].filter(Boolean).join(' · '),
  tag: 'Event',
});

const chatDated = (hit: ConversationSearchHit): PaletteHit => ({
  ...chatHit(hit),
  date: hit.updatedAt,
});

/** Only the calendar events a search of every kind would list. */
export async function searchEventHits(
  api: Api,
  query: FilteredQuery,
): Promise<PaletteHit[]> {
  const limit = sourceLimits(query.filters).event;
  if (limit === undefined) return [];
  const found = await runHostSearch(api, withoutKind(query), { event: limit });
  return found.event?.hits.map(eventHit) ?? [];
}

/** Most agent runs the palette lists for one search of every kind. */
const MAX_RUN_HITS = 5;

/** Said after a run's title in the palette. */
export const RUN_TAG = 'Run';

/** An agent run as a palette row: its title and where its words matched. */
const runHit = (hit: RunSearchHit): PaletteHit => ({
  kind: 'run',
  id: hit.id,
  title: hit.title,
  snippet: hit.snippet,
  tag: RUN_TAG,
  date: hit.createdAt,
});

/**
 * How many rows of each kind a search with `filters` lists: the usual mix,
 * with up to `MAX_HITS` tasks once a project or span narrows it; narrowed
 * to one kind (a tab), up to `MAX_NARROWED_HITS` of it and one of each
 * other, so every tab still has its count. The host leaves out what the
 * query rules out (mail, events and sites under a project, sites beside a
 * phrase).
 */
function sourceLimits(filters: SearchFilters): SearchRunKinds {
  const { kind, project, after, before } = filters;
  // A project, a span or a task's state already narrows: more tasks than the usual few.
  const narrowed =
    project !== undefined ||
    after !== undefined ||
    before !== undefined ||
    hasKindBound(filters);
  if (kind === undefined)
    return {
      page: MAX_HITS,
      task: narrowed ? MAX_HITS : MAX_TASK_HITS,
      chat: MAX_CHAT_HITS,
      run: MAX_RUN_HITS,
      mail: MAX_MAIL_HITS,
      event: MAX_EVENT_HITS,
      web: MAX_SITE_HITS,
    };
  const counts = Object.fromEntries(
    HOST_SEARCH_KINDS.map((each) => [each, 1]),
  ) as SearchRunKinds;
  const host = HostSearchKind.safeParse(kind);
  // Open tabs keep to themselves: sites only count.
  return host.success && kind !== 'web'
    ? { ...counts, [host.data]: MAX_NARROWED_HITS }
    : kind === 'web'
      ? { ...counts, web: MAX_NARROWED_HITS }
      : counts;
}

/**
 * The query without its kind: the limits keep to it, so the host still
 * counts the other kinds for their tabs.
 */
function withoutKind({ filters, ...query }: FilteredQuery): FilteredQuery {
  const rest = { ...filters };
  delete rest.kind;
  return { ...query, filters: rest };
}

/** The palette's kind for each host kind: sites are `web` to the host. */
const HIT_KIND: Record<HostSearchKind, PaletteHit['kind']> = {
  page: 'page',
  task: 'task',
  chat: 'chat',
  run: 'run',
  mail: 'mail',
  event: 'event',
  web: 'site',
};

/** The span the host keeps to: from the start of `after`, before `before`. */
export const hostSpan = ({ after, before }: SearchFilters): SearchSpan =>
  daySpan({ after: after?.day, before: before?.day });

type Api = Pick<AriadneBridge, 'call'>;

/**
 * One host search of `kinds` for `query`, the chips read as words again
 * (#1693); none when the query rules every kind out (events kept to a
 * project), so nothing is asked.
 */
async function runHostSearch(
  api: Api,
  { words, filters, sort }: FilteredQuery,
  kinds: SearchRunKinds,
): Promise<SearchRunResult> {
  const query = searchQueryOf(filters, words, sort);
  if (searchedKinds(query, kinds).length === 0) return { failed: [] };
  return api.call('search.run', { query, kinds });
}

/** One kind's answer as palette rows, each made by `row`. */
const rowsOf = <T>(
  answer: { hits: T[] } | undefined,
  row: (hit: T) => PaletteHit,
): PaletteHit[] => (answer ? answer.hits.map(row) : []);

/** Each host kind's answer as palette rows. */
function hostRows(found: SearchRunResult, kind: HostSearchKind): PaletteHit[] {
  switch (kind) {
    case 'page':
      return rowsOf(found.page, pageHit);
    case 'task':
      return rowsOf(found.task, taskHit);
    case 'chat':
      return rowsOf(found.chat, chatDated);
    case 'run':
      return rowsOf(found.run, runHit);
    case 'mail':
      return rowsOf(found.mail, mailHit);
    case 'event':
      return rowsOf(found.event, eventHit);
    case 'web':
      return rowsOf(found.web, siteHit);
  }
}

/**
 * Asks the host for every kind `query` lists, in one call (#1694), with
 * how many of each there are in all. Narrowed to one kind, only its rows
 * are listed; the others are asked for their counts. One failing kind
 * must not hide the others: it is reported, and only when every kind
 * searched failed does the search fail.
 */
export async function searchHost(
  api: Api,
  query: FilteredQuery,
  onError: (error: unknown) => void,
): Promise<SearchAnswer> {
  const { kind } = query.filters;
  const found = await runHostSearch(
    api,
    withoutKind(query),
    sourceLimits(query.filters),
  );
  const failed = found.failed.map(({ message }) => new Error(message));
  const answered = HOST_SEARCH_KINDS.some((each) => found[each]);
  if (failed[0] && !answered) throw failed[0];
  failed.forEach(onError);
  const totals: HitTotals = {};
  const hits: PaletteHit[] = [];
  for (const each of HOST_SEARCH_KINDS) {
    const answer = found[each];
    if (!answer) continue;
    totals[HIT_KIND[each]] = answer.total;
    if (kind === undefined || kind === each)
      hits.push(...hostRows(found, each));
  }
  return { hits, totals };
}

/**
 * The next rows of the host kind `query` keeps to, after the `listed`
 * there are, up to `MAX_SEARCH_TOTAL`; undefined once all are listed.
 */
export function moreHostRows(
  api: Api,
  query: FilteredQuery,
  { listed, total }: { listed: number; total: number },
): Promise<PaletteHit[]> | undefined {
  const host = HostSearchKind.safeParse(query.filters.kind);
  if (!host.success || listed >= Math.min(total, MAX_SEARCH_TOTAL)) return;
  const kind = host.data;
  return api
    .call('search.run', {
      query: searchQueryOf(query.filters, query.words, query.sort),
      kinds: { [kind]: MAX_NARROWED_HITS },
      offset: listed,
    })
    .then((found) => {
      const failed = found.failed[0];
      if (failed) throw new Error(failed.message);
      return hostRows(found, kind);
    });
}
