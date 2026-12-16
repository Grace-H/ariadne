/**
 * What a part's drawing depends on (#1218, #1219), as one string: the parts
 * are drawn again only when it changes, so a refresh never redraws a row
 * the user is on.
 */
import type { Page, Project, SavedView, SidebarPart } from '@ariadne/contracts';
import { agentsKey, type AgentsState } from './agents-part.ts';
import type { CodeState } from './code-part.ts';
import { searchKey } from './search-part.ts';
import type { SearchResult } from './search-watch.ts';

export interface PartKeyContext {
  project: Project;
  page(id: string): Page | undefined;
  /** The saved task views, or undefined while they load. */
  savedViews: readonly SavedView[] | undefined;
  code: CodeState;
  agents: AgentsState;
  search(part: SidebarPart): SearchResult | undefined;
}

export function partKey(part: SidebarPart, context: PartKeyContext): string {
  const { project, savedViews } = context;
  const pin = (id: string) => {
    const page = context.page(id);
    return page ? `${page.title}|${page.icon}` : 'gone';
  };
  switch (part.type) {
    case 'code': {
      const { workspace, failed } = context.code;
      const found = workspace
        ? JSON.stringify(workspace.folders)
        : failed
          ? 'failed'
          : 'looking';
      const folders = project.folders.map((f) => `${f.path}|${f.missing}`);
      return `${folders.join('\n')}\n${found}`;
    }
    case 'agents':
      return agentsKey(context.agents);
    case 'page':
    case 'database':
      return `${part.type}|${pin(part.pageId)}`;
    case 'tasks':
      return savedViews === undefined
        ? 'loading'
        : (savedViews.find((v) => v.id === part.savedViewId)?.name ?? 'gone');
    case 'link':
      return `${part.title}|${part.url}`;
    case 'search':
      return searchKey(part, { result: context.search(part) });
    default:
      return part.type;
  }
}
