/** What a smart section looks for, read with the search window's words (#1227, #1693). */
import {
  daySpan,
  localDay,
  searchSinceTime,
  type Project,
  type SearchDay,
  type SearchQuery,
} from '@ariadne/contracts';
import { parseSearch, searchText, type SearchFilters } from '@ariadne/database';
import type { SearchPart } from './search-watch.ts';

const WORDS = { today: 'today', week: 'this week', month: 'this month' };

/** The later of two days a search starts at. */
const later = (a?: SearchDay, b?: SearchDay): SearchDay | undefined =>
  a && b ? (a.day >= b.day ? a : b) : (a ?? b);

/**
 * The search a section stands for: its words read as the window reads
 * them (`"phrase"`, `-word`, `in:title`, and `page:`, `task:`, `after:`,
 * `before:` typed in them), kept to `project`, from its time too. Old
 * sections hold plain words, which read as themselves.
 */
export function smartSearch(
  project: Pick<Project, 'id' | 'name'>,
  part: SearchPart,
  now = new Date(),
): SearchQuery {
  const read = parseSearch(part.words, { projects: [project], now });
  const since = searchSinceTime(part.since, now);
  const fromSince: SearchDay | undefined =
    since && part.since !== 'any'
      ? { day: localDay(new Date(since)), words: WORDS[part.since] }
      : undefined;
  const after = later(read.after, fromSince);
  return {
    ...read,
    kind: read.kind === 'page' || read.kind === 'task' ? read.kind : part.kind,
    project: { id: project.id, name: project.name },
    ...(after ? { after } : {}),
  };
}

/** What to ask the host for a section: its words in the grammar, and its span. */
export function hostAsk(query: SearchQuery) {
  return {
    query: searchText({
      words: query.words,
      phrases: query.phrases,
      excluded: query.excluded,
      titleOnly: query.titleOnly,
    }),
    ...daySpan({ after: query.after?.day, before: query.before?.day }),
  };
}

/** The filters and words of the palette that show what `part` lists in `project`. */
export function searchOf(
  project: Pick<Project, 'id' | 'name'>,
  part: SearchPart,
  now = new Date(),
): [SearchFilters, string] {
  const query = smartSearch(project, part, now);
  const { phrases, excluded, titleOnly, kind, after, before } = query;
  return [
    {
      ...(kind ? { kind } : {}),
      ...(query.project ? { project: query.project } : {}),
      ...(after ? { after } : {}),
      ...(before ? { before } : {}),
      ...(phrases.length > 0 ? { phrases } : {}),
      ...(excluded.length > 0 ? { excluded } : {}),
      ...(titleOnly ? { titleOnly: true as const } : {}),
    },
    query.words,
  ];
}
