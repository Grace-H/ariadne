import { PROJECT_MEMORY_TITLE } from '@ariadne/contracts';
import type { Memory } from '../memory.ts';
import type { PageStore } from '../pages.ts';
import type { ProjectInstructionsStore } from './instructions.ts';
import type { ProjectMemoryStore } from './memory.ts';

/**
 * Why agents and the chat may not change a page, or undefined when they
 * may. `inside` also looks at the pages inside it, for a change that takes
 * them along (trash, move, duplicate).
 */
export type UserOnlyPages = (
  id: string,
  inside?: boolean,
) => string | undefined;

/**
 * The one rule for pages only the user changes: a project's Instructions
 * page, the user's own Memory page and every project's Memory page. It
 * looks the pages up at the moment of the change, so a Memory page made
 * after a chat or the agent server started is protected too. Saving a fact
 * (`remember`, `suggest_memory`, Save to memory) goes through the Memory
 * stores, not the page tools, and is not affected.
 */
export function userOnlyPages({
  instructions,
  memory,
  projectMemory,
  pages,
}: {
  instructions: Pick<ProjectInstructionsStore, 'userOnly'>;
  memory: Pick<Memory, 'pageId'>;
  projectMemory: Pick<ProjectMemoryStore, 'projectOfPage'>;
  pages: Pick<PageStore, 'list'>;
}): UserOnlyPages {
  const own = (id: string): string | undefined => {
    const instruction = instructions.userOnly(id);
    if (instruction !== undefined) return instruction;
    if (memory.pageId() === id || projectMemory.projectOfPage(id) !== undefined)
      return `Only the user changes a ${PROJECT_MEMORY_TITLE} page. Save a fact with remember or suggest_memory instead.`;
    return undefined;
  };
  return (id, inside = false) => {
    const why = own(id);
    if (why !== undefined || !inside) return why;
    const all = pages.list();
    const children = new Map<string, string[]>();
    for (const page of all) {
      if (page.parentId === null) continue;
      children.set(page.parentId, [
        ...(children.get(page.parentId) ?? []),
        page.id,
      ]);
    }
    const seen = new Set([id]);
    const queue = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const child of children.get(next) ?? []) {
        if (seen.has(child)) continue;
        seen.add(child);
        const found = own(child);
        if (found !== undefined)
          return `${found} It is inside this page, so this page stays as it is.`;
        queue.push(child);
      }
    }
    return undefined;
  };
}
