import {
  MAX_SIDEBAR_WAITING,
  RunState,
  runState,
  type RunPermissionRequest,
  type RunSummary,
} from '@ariadne/contracts';
import { and, asc, eq, notInArray, or, sql } from 'drizzle-orm';
import type { WorkspaceDb } from '../../db/index.ts';
import { agentRuns } from '../../db/schema.ts';

/**
 * The runs of `projectId` (all when left out) as the sidebar's Agents part
 * shows them (#1221): how many are in each state, and the first few that
 * wait on the user by name. The database counts and picks, so a workspace
 * with thousands of runs reads only a handful of rows.
 */
export function summarizeRuns(
  db: WorkspaceDb,
  pendingOf: (id: string) => RunPermissionRequest[],
  projectId?: string,
): RunSummary {
  const inProject =
    projectId === undefined ? undefined : eq(agentRuns.projectId, projectId);
  const counts = Object.fromEntries(
    RunState.options.map((state) => [state, 0]),
  ) as Record<RunState, number>;
  const grouped = db
    .select({
      status: agentRuns.status,
      review: agentRuns.review,
      runs: sql<number>`count(*)`,
    })
    .from(agentRuns)
    .where(inProject)
    .groupBy(agentRuns.status, agentRuns.review)
    .all();
  for (const { status, review, runs } of grouped)
    counts[runState({ status, review })] += runs;

  // As `runNeedsYou` reads a run: asking for permission, or work to review.
  // Questions come first, then the longest waiting.
  const rows = db
    .select({
      id: agentRuns.id,
      title: agentRuns.title,
      harness: agentRuns.harness,
      status: agentRuns.status,
    })
    .from(agentRuns)
    .where(
      and(
        inProject,
        or(
          eq(agentRuns.status, 'waiting'),
          and(
            eq(agentRuns.review, 'pending'),
            notInArray(agentRuns.status, [
              'queued',
              'running',
              'waiting',
              'limited',
            ]),
          ),
        ),
      ),
    )
    .orderBy(
      sql`case when ${agentRuns.status} = 'waiting' then 0 else 1 end`,
      asc(agentRuns.updatedAt),
      asc(agentRuns.id),
    )
    .limit(MAX_SIDEBAR_WAITING)
    .all();
  return {
    waiting: rows.map(({ id, title, harness, status }) => ({
      id,
      title,
      harness,
      ask:
        status === 'waiting'
          ? { kind: 'permission', tool: pendingOf(id)[0]?.tool ?? '' }
          : { kind: 'review' },
    })),
    waitingTotal: counts.waiting + counts.review,
    counts,
  };
}
