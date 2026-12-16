/** What a smart section hands the palette for See all (#1227). */
import { localDay, searchSinceTime, type Project } from '@ariadne/contracts';
import type { SearchFilters } from '../search-filters/read-search-filters.ts';
import type { SearchPart } from './search-watch.ts';

const WORDS = { today: 'today', week: 'this week', month: 'this month' };

/** The filters and words of the palette that show what `part` lists in `project`. */
export function searchOf(
  project: Pick<Project, 'id' | 'name'>,
  part: SearchPart,
  now = new Date(),
): [SearchFilters, string] {
  const after = searchSinceTime(part.since, now);
  return [
    {
      kind: part.kind,
      project: { id: project.id, name: project.name },
      ...(after && part.since !== 'any'
        ? {
            after: { day: localDay(new Date(after)), words: WORDS[part.since] },
          }
        : {}),
    },
    part.words,
  ];
}
