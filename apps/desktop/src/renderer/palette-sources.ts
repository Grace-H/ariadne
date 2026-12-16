import {
  daySpan,
  HOST_SEARCH_KINDS,
  HostSearchKind,
  MAX_NARROWED_HITS,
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
  withTaskHits,
  type PaletteHit,
} from './palette.ts';
import type { FilteredQuery } from './search-filters/filter-bar.ts';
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

/** Only the calendar events a search of every kind would list. */
export async function searchEventHits(
  api: Api,
  query: FilteredQuery,
): Promise<PaletteHit[]> {
  const limit = sourceLimits(query.filters).event;
  if (limit === undefined) return [];
  const found = await runHostSearch(api, query, { event: limit });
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
});

/**
 * How many rows of each kind a search with `filters` lists: one kind up to
 * `MAX_NARROWED_HITS`, or the usual mix, with up to `MAX_HITS` tasks once
 * a project or span narrows it. The host leaves out what the query rules
 * out (mail, events and sites under a project, sites beside a phrase).
 */
function sourceLimits({
  kind,
  project,
  after,
  before,
}: SearchFilters): SearchRunKinds {
  // A project or a span already narrows: more tasks than the usual few.
  const narrowed =
    project !== undefined || after !== undefined || before !== undefined;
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
  const host = HostSearchKind.safeParse(kind);
  return host.success ? { [host.data]: MAX_NARROWED_HITS } : {};
}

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
  { words, filters }: FilteredQuery,
  kinds: SearchRunKinds,
): Promise<SearchRunResult> {
  const query = searchQueryOf(filters, words);
  if (searchedKinds(query, kinds).length === 0) return { failed: [] };
  return api.call('search.run', { query, kinds });
}

/**
 * Asks the host for every kind `query` lists, in one call (#1694), and
 * puts them in the palette's order: tasks, pages, conversations, runs,
 * mail, events, sites. One failing kind must not hide the others: it is
 * reported, and only when every kind searched failed does the search fail.
 */
export async function searchHost(
  api: Api,
  query: FilteredQuery,
  onError: (error: unknown) => void,
): Promise<PaletteHit[]> {
  const kinds = sourceLimits(query.filters);
  const found = await runHostSearch(api, query, kinds);
  const failed = found.failed.map(({ message }) => new Error(message));
  const answered = HOST_SEARCH_KINDS.some((kind) => found[kind]);
  if (failed[0] && !answered) throw failed[0];
  failed.forEach(onError);
  const hits = <T>(answer: { hits: T[] } | undefined): T[] =>
    answer?.hits ?? [];
  return [
    ...withTaskHits(hits(found.task), hits(found.page).map(pageHit)),
    ...hits(found.chat).map(chatHit),
    ...hits(found.run).map(runHit),
    ...hits(found.mail).map(mailHit),
    ...hits(found.event).map(eventHit),
    ...hits(found.web).map(siteHit),
  ];
}
