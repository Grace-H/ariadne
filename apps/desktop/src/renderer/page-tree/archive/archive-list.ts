import type { Page, Project } from '@ariadne/contracts';
import { pagesOf } from '../tree.ts';

/** An archived page as the Archive lists it: the page and how many pages it holds. */
export interface ArchiveEntry {
  page: Page;
  /** Pages inside it that were archived with it. */
  inside: number;
}

/**
 * The pages the Archive lists: those archived themselves, not the pages
 * inside them, newest first, for the project the sidebar shows (or all).
 * Restoring one brings its subpages back with it.
 */
export function archiveEntries(
  pages: readonly Page[],
  project: string | undefined,
  archivedProjects: readonly Pick<Project, 'id'>[],
): ArchiveEntry[] {
  const shown = pagesOf(pages, project, archivedProjects).filter(
    (page) => page.archivedAt !== null,
  );
  const ids = new Set(shown.map((page) => page.id));
  const inside = new Map<string, number>();
  // Every archived page counts once for each archived page above it.
  const byId = new Map(shown.map((page) => [page.id, page]));
  for (const page of shown) {
    let above = page.parentId === null ? undefined : byId.get(page.parentId);
    // Each step goes up one level of a tree, so this ends.
    while (above) {
      inside.set(above.id, (inside.get(above.id) ?? 0) + 1);
      above = above.parentId === null ? undefined : byId.get(above.parentId);
    }
  }
  return shown
    .filter((page) => page.parentId === null || !ids.has(page.parentId))
    .sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''))
    .map((page) => ({ page, inside: inside.get(page.id) ?? 0 }));
}

/** The line under an archived page: what is inside, its project, when. */
export function archiveMeta(
  entry: ArchiveEntry,
  project: string | undefined,
): string {
  const parts: string[] = [];
  if (entry.inside === 1) parts.push('With 1 subpage');
  else if (entry.inside > 1) parts.push(`With ${entry.inside} subpages`);
  if (project) parts.push(`From ${project}`);
  const when = new Date(entry.page.archivedAt ?? 0);
  parts.push(
    `Archived ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`,
  );
  return parts.join(' · ');
}
