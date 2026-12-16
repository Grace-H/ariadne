/**
 * What the host counted in the chosen project's runs (#1221), for the Agents
 * part. It asks again whenever a run changes, in any window, so the part
 * follows the agents as they work, and only while an Agents part shows.
 * Changes arrive in bursts (a run per message of a pair), so asks within a
 * moment of each other become one.
 */
import type { Project, RunSummary } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { followHost } from '../follow-host.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { AgentsState } from './agents-part.ts';

/** How long changes are gathered before the host is asked. */
const GATHER_MS = 120;

export interface AgentsWatch {
  /** What was counted for `project`; nothing yet, or when it could not be. */
  state(project: Project): AgentsState;
  /** Follows `project`'s runs, or stops with undefined (no Agents part shows). */
  watch(project: Project | undefined): void;
}

export function createAgentsWatch(
  api: Pick<
    AriadneBridge,
    'call' | 'onHostEvent' | 'onHostState' | 'getHostState'
  >,
  /** Redraws the parts once a count arrived. */
  changed: () => void,
): AgentsWatch {
  const loads = latestAnswer();
  let found: { projectId: string; summary: RunSummary } | undefined;
  let current: Project | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function load(): void {
    timer = undefined;
    const project = current;
    if (!project) return;
    const asked = loads.ask();
    api.call('runs.summary', { projectId: project.id }).then(
      (summary) => {
        if (asked.stale()) return;
        found = { projectId: project.id, summary };
        changed();
      },
      // The counts stay as they were until the next change or connection.
      () => undefined,
    );
  }

  /** Asks soon, once for all the changes that come together. */
  function loadSoon(): void {
    if (!current || timer !== undefined) return;
    timer = setTimeout(load, GATHER_MS);
  }

  followHost(api, {
    load: loadSoon,
    events: ['runs.changed', 'runs.removed', 'needsYou.changed'],
  });

  return {
    state(project) {
      return {
        summary: found?.projectId === project.id ? found.summary : undefined,
      };
    },
    watch(project) {
      if (project?.id === current?.id) {
        current = project;
        return;
      }
      current = project;
      if (!project) {
        loads.drop();
        clearTimeout(timer);
        timer = undefined;
        return;
      }
      load();
    },
  };
}
