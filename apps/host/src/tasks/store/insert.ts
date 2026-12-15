import { randomUUID } from 'node:crypto';
import type { Task, TaskKind, TaskStatus } from '@ariadne/contracts';
import * as Y from 'yjs';
import { taskDocs, tasks } from '../../db/schema.ts';
import { checkPlacement } from './placement.ts';
import { inheritedSprint } from './sprint.ts';
import {
  requireProject,
  requireRun,
  requireTask,
  takeNumber,
} from './queries.ts';
import { endPosition } from './move.ts';
import { newTaskTarget, statusIdOfRow, statusesByProject } from './status.ts';
import { now, toTask, type Tx } from './rows.ts';

/** What a new task is made of. */
export interface NewRow {
  title: string;
  status: TaskStatus;
  kind: TaskKind;
  parentId: string | null;
  projectId: string | null;
  fromRun: string | null;
  statusId: string | undefined;
}

/**
 * Inserts a task at the end of its status (the status of its project named
 * by `statusId`, else of `status`), with an empty description, and returns
 * it. Checks where it goes first.
 */
export function insertTask(tx: Tx, fields: NewRow): { task: Task; id: string } {
  const { title, status, kind, parentId, fromRun, statusId } = fields;
  const id = randomUUID();
  if (kind !== 'task' || parentId !== null) {
    checkPlacement(tx, id, { kind, parentId });
  }
  const project =
    parentId !== null ? requireTask(tx, parentId).projectId : fields.projectId;
  if (parentId === null) requireProject(tx, project);
  requireRun(tx, fromRun);
  const byProject = statusesByProject(tx);
  const target = newTaskTarget(project, status, statusId, byProject);
  const row = {
    id,
    number: takeNumber(tx),
    title,
    status: target.status,
    statusId: target.statusId,
    position: endPosition(tx, target.status),
    priority: 'none' as const,
    dueDate: null,
    kind,
    parentId,
    archiveState: 'active' as const,
    doneAt: target.status === 'done' ? now() : null,
    projectId: project,
    sprintId: inheritedSprint(tx, parentId) ?? null,
    repeat: null,
    remindAt: null,
    todayOn: null,
    todayPosition: null,
    fromRun,
    createdAt: now(),
    updatedAt: now(),
  };
  tx.insert(tasks).values(row).run();
  tx.insert(taskDocs)
    .values({
      taskId: id,
      state: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())),
    })
    .run();
  return {
    id,
    task: toTask(
      { ...row, milestoneId: null },
      { statusId: statusIdOfRow(row, byProject) },
    ),
  };
}
