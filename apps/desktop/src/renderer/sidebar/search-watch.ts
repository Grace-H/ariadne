/**
 * What the smart sections of the chosen project find (#1227): one search per
 * section, asked of the host while the section shows and again whenever pages
 * or tasks change (in any window), when the window comes back to the front
 * and after midnight, since "this week" moves on. Changes arrive in bursts
 * (every save of a page you type in), so asks within a moment of each other
 * become one, and each section keeps only its newest answer.
 */
import {
  MAX_NARROWED_HITS,
  MAX_SMART_ROWS,
  type Project,
  type SidebarPart,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { followHost } from '../follow-host.ts';
import { latestAnswerPer } from '../latest-answer.ts';
import { everyMidnight } from '../midnight.ts';
import { hostAsk, smartSearch } from './search-of.ts';

export type SearchPart = Extract<SidebarPart, { type: 'search' }>;

/** What a smart section found: up to one row more than it shows, or that it couldn't look. */
export type SearchResult = { rows: { id: string; title: string }[] } | 'failed';

/** How long changes are gathered before the host is asked. */
const GATHER_MS = 600;

/** Pages asked for, so that archived ones can be left out and ten remain. */
const PAGE_ASK = MAX_NARROWED_HITS;

export interface SearchWatch {
  /** The answer to `part`, once there is one for what it looks for now. */
  state(part: SearchPart): SearchResult | undefined;
  /** Follows these sections of `project`; none stops it and forgets the answers. */
  watch(project: Project | undefined, parts: readonly SearchPart[]): void;
  /** Asks again at once, for a Try again after a failure. */
  retry(): void;
}

/** What a section looks for, as a string: an answer is only for the same. */
const lookFor = (part: SearchPart) =>
  JSON.stringify([part.kind, part.words, part.since]);

export function createSearchWatch(
  api: Pick<
    AriadneBridge,
    'call' | 'onHostEvent' | 'onHostState' | 'getHostState'
  >,
  /** Redraws the parts once an answer arrived. */
  changed: () => void,
): SearchWatch {
  const loads = latestAnswerPer<string>();
  const found = new Map<string, { look: string; result: SearchResult }>();
  let project: Project | undefined;
  let parts: readonly SearchPart[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function rowsOf(part: SearchPart, current: Project) {
    // The words are read as the search window reads them (#1693): a section
    // may hold "phrases", -words, in:title and its own page:, after: and so on.
    const search = smartSearch(current, part);
    const scope = { ...hostAsk(search), projectId: current.id };
    if (search.kind === 'task') {
      const tasks = await api.call('tasks.search', {
        ...scope,
        limit: MAX_SMART_ROWS + 1,
      });
      return tasks.map((task) => ({ id: task.id, title: task.title }));
    }
    const pages = await api.call('pages.search', { ...scope, limit: PAGE_ASK });
    // An archived page is out of the tree, so it is out of the sections too.
    return pages
      .filter((page) => !page.archived)
      .slice(0, MAX_SMART_ROWS + 1)
      .map((page) => ({ id: page.id, title: page.title }));
  }

  function loadAll(): void {
    timer = undefined;
    const now = project;
    if (!now) return;
    for (const part of parts) {
      const asked = loads.ask(part.id);
      const look = lookFor(part);
      rowsOf(part, now).then(
        (rows) => {
          if (asked.stale()) return;
          found.set(part.id, { look, result: { rows } });
          changed();
        },
        () => {
          if (asked.stale()) return;
          // Rows shown stay while a later look fails; with none, say so.
          if (found.get(part.id)?.look !== look)
            found.set(part.id, { look, result: 'failed' });
          changed();
        },
      );
    }
  }

  /** Asks soon, once for all the changes that come together. */
  function loadSoon(): void {
    if (!project || parts.length === 0 || timer !== undefined) return;
    timer = setTimeout(loadAll, GATHER_MS);
  }

  followHost(api, {
    load: loadSoon,
    events: ['pages.changed', 'tasks.changed'],
  });
  window.addEventListener('focus', loadSoon);
  everyMidnight(loadSoon);

  return {
    state(part) {
      const answer = found.get(part.id);
      return answer?.look === lookFor(part) ? answer.result : undefined;
    },
    watch(next, nextParts) {
      const before = new Map(parts.map((part) => [part.id, lookFor(part)]));
      const same =
        next?.id === project?.id &&
        nextParts.length === parts.length &&
        nextParts.every((part) => before.get(part.id) === lookFor(part));
      if (next?.id !== project?.id) {
        // Part ids repeat from project to project.
        found.clear();
        loads.drop();
      }
      project = next;
      parts = nextParts;
      if (!next || nextParts.length === 0) {
        loads.drop();
        found.clear();
        clearTimeout(timer);
        timer = undefined;
        return;
      }
      for (const id of [...found.keys()])
        if (!nextParts.some((part) => part.id === id)) {
          found.delete(id);
          loads.drop(id);
        }
      if (!same) {
        clearTimeout(timer);
        loadAll();
      }
    },
    retry() {
      clearTimeout(timer);
      loadAll();
    },
  };
}
