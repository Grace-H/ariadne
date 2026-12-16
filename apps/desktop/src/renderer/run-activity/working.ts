/**
 * Who is working where (#1223): the pure rules behind the amber dots, and
 * the words their tooltips and accessible names say.
 */
import { RUN_HARNESSES, type Page, type RunActivity } from '@ariadne/contracts';

/** Most run names a tooltip lists before it says how many more. */
const NAMED = 3;

/** What a dot says: who works and on what, such as `Claude Code is working here: Write the rules`. */
export function workingWords(
  runs: readonly RunActivity[],
  where = 'here',
): string {
  const name = (run: RunActivity) => run.title.trim() || 'Untitled run';
  const [only] = runs;
  if (runs.length === 1 && only)
    return `${RUN_HARNESSES[only.harness].name} is working ${where}: ${name(only)}`;
  const shown = runs.slice(0, NAMED).map(name).join(', ');
  const more = runs.length - NAMED;
  return `${runs.length.toLocaleString('en')} agents are working ${where}: ${shown}${more > 0 ? ` and ${more.toLocaleString('en')} more` : ''}`;
}

/** The runs touching page `id` itself. */
export function runsOnPage(
  activity: readonly RunActivity[],
  id: string,
): RunActivity[] {
  return activity.filter((run) => run.pageIds.includes(id));
}

/** The runs touching a page somewhere below page `id`, as a folded row hides it. */
export function runsBelowPage(
  activity: readonly RunActivity[],
  pagesById: ReadonlyMap<string, Page>,
  id: string,
): RunActivity[] {
  return activity.filter((run) =>
    run.pageIds.some((touched) => isBelow(pagesById, touched, id)),
  );
}

/** Whether `id` is inside `ancestor`. A parent loop in bad data ends the walk. */
function isBelow(
  pagesById: ReadonlyMap<string, Page>,
  id: string,
  ancestor: string,
): boolean {
  const seen = new Set<string>();
  for (
    let at = pagesById.get(id)?.parentId;
    at && !seen.has(at);
    at = pagesById.get(at)?.parentId
  ) {
    if (at === ancestor) return true;
    seen.add(at);
  }
  return false;
}

/** The runs working in project `projectId`. */
export function runsInProject(
  activity: readonly RunActivity[],
  projectId: string,
): RunActivity[] {
  return activity.filter((run) => run.projectId === projectId);
}

/**
 * The runs touching a page of project `projectId`, or of any project when it
 * is undefined: what the Pages section's heading marks.
 */
export function runsInPages(
  activity: readonly RunActivity[],
  pagesById: ReadonlyMap<string, Page>,
  projectId: string | undefined,
): RunActivity[] {
  return activity.filter((run) =>
    run.pageIds.some((id) => {
      const page = pagesById.get(id);
      return (
        page !== undefined &&
        (projectId === undefined || page.projectId === projectId)
      );
    }),
  );
}
