import {
  MAX_TASK_TITLE_CHARS,
  PAGE_CONTENT_FIELD,
  propertyValueProblem,
  type RpcMethodName,
  type TaskTemplate,
  type TaskTemplateDraft,
} from '@ariadne/contracts';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { WorkspaceDb } from '../db/index.ts';
import { taskTemplates as table } from '../db/schema.ts';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { fromMarkdown, MarkdownError } from '../markdown/parse.ts';
import type { TaskStore } from './store.ts';
import { taskPropertiesOf } from './store/field-values.ts';
import { foldName } from './store/labels.ts';
import { requireProject } from './store/queries.ts';
import { TaskError } from './store/rows.ts';

function blocks({ description, checklist }: TaskTemplateDraft) {
  try {
    return [
      ...fromMarkdown(description),
      ...fromMarkdown(checklist.map((item) => '- [ ] ' + item).join('\n')),
    ];
  } catch (error) {
    if (error instanceof MarkdownError) throw new TaskError(error.message);
    throw error;
  }
}

export class TaskTemplates {
  readonly #db: WorkspaceDb;
  readonly #tasks: TaskStore;
  constructor(db: WorkspaceDb, tasks: TaskStore) {
    this.#db = db;
    this.#tasks = tasks;
  }

  list(projectId: string): TaskTemplate[] {
    requireProject(this.#db, projectId);
    return this.#db
      .select()
      .from(table)
      .where(eq(table.projectId, projectId))
      .all()
      .map(({ id, content }) => ({ id, projectId, ...content }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  save(draft: TaskTemplateDraft, id?: string): TaskTemplate {
    const { projectId, ...content } = draft;
    const siblings = this.list(projectId);
    if (id && !siblings.some((t) => t.id === id))
      throw new TaskError('Template no longer exists.');
    if (!id && siblings.length >= 50)
      throw new TaskError('Remove a template first. Each project can have 50.');
    if (
      siblings.some(
        (t) => t.id !== id && foldName(t.name) === foldName(content.name),
      )
    )
      throw new TaskError('Choose another template name.');
    const labels = new Set(this.#tasks.labels().map((l) => l.id));
    if (content.labels.some((label) => !labels.has(label)))
      throw new TaskError('A label no longer exists. Reopen the template.');
    const properties = taskPropertiesOf(this.#db, projectId);
    for (const [key, value] of Object.entries(content.fieldValues)) {
      const field = properties.find((p) => p.id === key);
      if (!field || !['text', 'number', 'select', 'date'].includes(field.type))
        throw new TaskError('Choose a field of this project.');
      const problem = propertyValueProblem(field, value);
      if (problem) throw new TaskError(problem);
    }
    blocks(draft);
    const key = id ?? randomUUID();
    if (id)
      this.#db.update(table).set({ content }).where(eq(table.id, id)).run();
    else this.#db.insert(table).values({ id: key, projectId, content }).run();
    return { id: key, ...draft };
  }

  delete(projectId: string, id: string) {
    return (
      this.#db
        .delete(table)
        .where(and(eq(table.projectId, projectId), eq(table.id, id)))
        .returning({ id: table.id })
        .get() !== undefined
    );
  }

  /**
   * What of a template still exists: the labels and field values that were
   * deleted or no longer fit their field since it was saved are left out, and
   * named in `skipped`, so a template never stops working.
   */
  #usable({ labels, fieldValues }: TaskTemplate, projectId: string) {
    const known = new Set(this.#tasks.labels().map((l) => l.id));
    const properties = taskPropertiesOf(this.#db, projectId);
    const skipped: string[] = [];
    const kept = labels.filter((label) => known.has(label));
    if (kept.length < labels.length)
      skipped.push(`${labels.length - kept.length} deleted label(s)`);
    const values: TaskTemplate['fieldValues'] = {};
    for (const [key, value] of Object.entries(fieldValues)) {
      const field = properties.find((p) => p.id === key);
      if (!field) skipped.push('a deleted field');
      else if (propertyValueProblem(field, value))
        skipped.push(`${field.name}, whose choices changed`);
      else values[key] = value;
    }
    return { labels: kept, fieldValues: values, skipped };
  }

  /** Makes a task; `skipped` names what the template had that no longer exists. */
  apply(projectId: string, id: string, title: string, origin: unknown) {
    const template = this.list(projectId).find((t) => t.id === id);
    if (!template)
      throw new TaskError('Template no longer exists in this project.');
    const fullTitle = template.prefix + title;
    if (fullTitle.length > MAX_TASK_TITLE_CHARS)
      throw new TaskError('Shorten the task title or template prefix.');
    const { priority, status } = template;
    const { labels, fieldValues, skipped } = this.#usable(template, projectId);
    const body = blocks(template);
    const tasks = this.#tasks;
    // Publish one change only after the fields and description both commit.
    const task = tasks.hold(() =>
      this.#db.transaction(() => {
        const task = tasks.create(fullTitle, status, origin, { projectId });
        tasks.setFields(task.id, { priority, labels, fieldValues }, origin);
        if (body.length)
          tasks.writeDescription(
            task.id,
            (doc) => doc.getXmlFragment(PAGE_CONTENT_FIELD).insert(0, body),
            origin,
          );
        return tasks.get(task.id);
      }),
    );
    return { task, skipped, checklist: template.checklist.length };
  }
}

type Method = Extract<RpcMethodName, `taskTemplates.${string}`>;
export function taskTemplateFeature({
  workspace,
  clients,
}: HostContext): HostFeature<Method> {
  const { templates } = workspace.tasks;
  function changed<T>(projectId: string, result: T) {
    clients.broadcast({
      type: 'event',
      event: 'taskTemplates.changed',
      data: { projectId },
    });
    return result;
  }
  return {
    handlers: {
      'taskTemplates.list': ({ projectId }) => templates.list(projectId),
      'taskTemplates.create': (draft) =>
        changed(draft.projectId, templates.save(draft)),
      'taskTemplates.update': ({ id, ...draft }) =>
        changed(draft.projectId, templates.save(draft, id)),
      'taskTemplates.delete': ({ id, projectId }) =>
        changed(projectId, { deleted: templates.delete(projectId, id) }),
      'taskTemplates.apply': ({ projectId, id, title }, connection) =>
        templates.apply(projectId, id, title, connection).task,
    },
  };
}
