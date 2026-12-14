import { z } from 'zod';
import { MAX_PROJECT_FIELDS } from './custom-fields.ts';
import { ProjectId } from './projects.ts';
import {
  MAX_TASK_LABELS,
  Task,
  TaskLabelId,
  TaskPriority,
  TaskStatus,
  TaskTitle,
} from './tasks.ts';

const line = z.string().regex(/^[^\r\n]*$/);
const owner = z.object({ projectId: ProjectId });
const reference = owner.extend({ id: z.uuid() });
const fields = z
  .record(
    z.uuid(),
    z.union([
      z.string().max(2000),
      z.number(),
      z.object({ start: z.iso.date() }),
    ]),
  )
  .refine((values) => Object.keys(values).length <= MAX_PROJECT_FIELDS);

export const TaskTemplateDraft = owner.extend({
  name: line.trim().min(1, 'Give the template a name.').max(80),
  prefix: line.max(200).default(''),
  description: z.string().max(20000).default(''),
  checklist: z.array(line.trim().min(1).max(500)).max(100).default([]),
  labels: z.array(TaskLabelId).max(MAX_TASK_LABELS).default([]),
  fieldValues: fields.default({}),
  priority: TaskPriority.default('none'),
  status: TaskStatus.default('todo'),
});
export type TaskTemplateDraft = z.infer<typeof TaskTemplateDraft>;
export const TaskTemplate = TaskTemplateDraft.extend({ id: z.uuid() });
export type TaskTemplate = z.infer<typeof TaskTemplate>;

export const TaskTemplateMethods = {
  'taskTemplates.list': { params: owner, result: z.array(TaskTemplate) },
  'taskTemplates.create': { params: TaskTemplateDraft, result: TaskTemplate },
  'taskTemplates.update': { params: TaskTemplate, result: TaskTemplate },
  'taskTemplates.delete': {
    params: reference,
    result: z.object({ deleted: z.boolean() }),
  },
  'taskTemplates.apply': {
    params: reference.extend({ title: TaskTitle.default('') }),
    result: Task,
  },
} as const;
export const TaskTemplateEvents = [
  z.object({
    type: z.literal('event'),
    event: z.literal('taskTemplates.changed'),
    data: owner,
  }),
] as const;
