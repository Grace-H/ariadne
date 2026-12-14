import { desc, eq } from 'drizzle-orm';
import type { WorkspaceDb } from './db/index.ts';
import { projectUpdates, type projects } from './db/schema.ts';
import { actorOf } from './origins.ts';
import type { ProjectFields } from './project-fields.ts';
import { RpcError } from './rpc.ts';

/** A request the client got wrong, such as a missing project. */
export class ProjectError extends RpcError {
  constructor(message: string) {
    super('bad_request', message);
  }
}

/** Keep the rail's current status and its history in the same transaction. */
export function recordStatus(
  tx: Pick<WorkspaceDb, 'select' | 'delete' | 'insert'>,
  before: typeof projects.$inferSelect,
  fields: ProjectFields,
  { at, origin }: { at: string; origin: unknown },
) {
  const id = before.id;
  if (fields.undoStatus !== undefined) {
    if (fields.undoStatus !== before.statusId || fields.status || fields.note)
      throw new ProjectError(
        'The project status has changed since. Check the latest update.',
      );
    tx.delete(projectUpdates)
      .where(eq(projectUpdates.id, fields.undoStatus))
      .run();
    const last = tx
      .select()
      .from(projectUpdates)
      .where(eq(projectUpdates.projectId, id))
      .orderBy(desc(projectUpdates.id))
      .get();
    return { status: last?.status ?? null, statusId: last?.id ?? null };
  } else if (
    fields.note ||
    (fields.status && fields.status !== before.status)
  ) {
    const status = fields.status ?? before.status;
    if (!status) throw new ProjectError('Choose a status for this update.');
    const saved = tx
      .insert(projectUpdates)
      .values({
        projectId: id,
        at,
        status,
        note: fields.note ?? null,
        actor: JSON.stringify(actorOf(origin)),
      })
      .returning()
      .get();
    return { status, statusId: saved.id };
  }
  return {};
}
