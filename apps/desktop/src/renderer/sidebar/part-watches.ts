/**
 * What the parts that ask the host read, kept together (#1219, #1221, #1227):
 * the Code part's branches, the Agents part's counts and the smart sections'
 * answers. Each is followed only while a part that needs it shows.
 */
import type { Project, SidebarPart } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { createAgentsWatch } from './agents-watch.ts';
import type { AgentsState } from './agents-part.ts';
import type { CodeState } from './code-part.ts';
import {
  createSearchWatch,
  type SearchPart,
  type SearchResult,
} from './search-watch.ts';
import { createWorkspaceWatch } from './workspace-watch.ts';

/** What the parts draw from, besides the project and its pages. */
interface PartFacts {
  code: CodeState;
  agents: AgentsState;
  /** What a smart section found. */
  search(part: SidebarPart): SearchResult | undefined;
}

export interface PartWatches {
  facts(project: Project): PartFacts;
  /** Follows what the shown `parts` of `project` need; undefined stops all. */
  watch(project: Project | undefined, parts: readonly SidebarPart[]): void;
  /** Looks again at once, after a smart section's search failed. */
  retry(): void;
}

export function createPartWatches(
  api: Pick<
    AriadneBridge,
    'call' | 'onHostEvent' | 'onHostState' | 'getHostState'
  >,
  /** Redraws the parts once an answer arrived. */
  changed: () => void,
): PartWatches {
  const workspace = createWorkspaceWatch(api, changed);
  const agents = createAgentsWatch(api, changed);
  const searches = createSearchWatch(api, changed);
  return {
    facts: (project) => ({
      code: workspace.state(project),
      agents: agents.state(project),
      search: (part) =>
        part.type === 'search' ? searches.state(part) : undefined,
    }),
    watch(project, parts) {
      const shows = (type: string) => parts.some((part) => part.type === type);
      agents.watch(shows('agents') ? project : undefined);
      workspace.watch(shows('code') ? project : undefined);
      searches.watch(
        project,
        parts.filter((part): part is SearchPart => part.type === 'search'),
      );
    },
    retry: searches.retry,
  };
}
