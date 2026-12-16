/**
 * Puts the amber dots (#1223) on whatever a window draws. An element asks
 * for a dot with `data-working`, saying what it stands for:
 *
 * - `page:<id>`: the page `id`.
 * - `branch:<id>`: a page with its subpages folded away, so work inside counts.
 * - `project:<id>`: a project and the parts that stand for its folders and runs.
 * - `pages:<id>` or `pages:*`: the Pages section of a project, or of all.
 */
import type { Page, RunActivity } from '@ariadne/contracts';
import { showWorking } from './dot.ts';
import {
  runsBelowPage,
  runsInPages,
  runsInProject,
  runsOnPage,
} from './working.ts';

/** What the dots are drawn from. */
export interface WorkingNow {
  activity: readonly RunActivity[];
  pagesById: ReadonlyMap<string, Page>;
}

/** The runs a `data-working` value stands for. */
export function runsFor(
  spec: string,
  { activity, pagesById }: WorkingNow,
): RunActivity[] {
  const at = spec.indexOf(':');
  const kind = spec.slice(0, at);
  const id = spec.slice(at + 1);
  switch (kind) {
    case 'page':
      return runsOnPage(activity, id);
    case 'branch': {
      const below = runsBelowPage(activity, pagesById, id);
      const here = runsOnPage(activity, id).filter(
        (run) => !below.includes(run),
      );
      return [...here, ...below];
    }
    case 'project':
      return runsInProject(activity, id);
    case 'pages':
      return runsInPages(activity, pagesById, id === '*' ? undefined : id);
    default:
      return [];
  }
}

/** Where a dot's words say the work is, for each kind. */
function whereOf(spec: string): string {
  const kind = spec.slice(0, spec.indexOf(':'));
  return kind === 'project' ? 'in this project' : 'here';
}

/** Shows the dot on `element` for what its `data-working` stands for. */
export function syncWorkingOn(element: HTMLElement, now: WorkingNow): void {
  const spec = element.dataset['working'];
  if (spec === undefined) return;
  showWorking(element, runsFor(spec, now), whereOf(spec));
}

/** Shows the dots on every element in `root` that asks for one. */
export function syncWorking(root: ParentNode, now: WorkingNow): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-working]'))
    syncWorkingOn(element, now);
}
