import { TaskTemplateMethods } from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PlanningTools } from './labels-fields.ts';
import { text } from './text.ts';

export function registerTaskTemplates(
  server: McpServer,
  { tasks, origin, guard }: PlanningTools,
) {
  server.registerTool(
    'list_task_templates',
    {
      description:
        'List a project’s task templates with their defaults. Get projectId from list_projects.',
      inputSchema: TaskTemplateMethods['taskTemplates.list'].params.shape,
      annotations: { readOnlyHint: true },
    },
    guard(({ projectId }: { projectId: string }) =>
      text(
        tasks.templates
          .list(projectId)
          .map(
            (t) =>
              `${t.id}: ${t.name} (prefix "${t.prefix}", ${t.status}, ${t.priority} priority, ${t.labels.length} label(s), ${Object.keys(t.fieldValues).length} field value(s), ${t.checklist.length} checklist item(s))`,
          )
          .join('\n') || 'No templates in this project.',
      ),
    ),
  );
  server.registerTool(
    'create_task_from_template',
    {
      description:
        'Create a task from a template in this project. The title follows the template prefix. Get id from list_task_templates.',
      inputSchema: TaskTemplateMethods['taskTemplates.apply'].params.shape,
    },
    guard(
      ({
        projectId,
        id,
        title,
      }: {
        projectId: string;
        id: string;
        title: string;
      }) => {
        const { task, skipped, checklist } = tasks.templates.apply(
          projectId,
          id,
          title,
          origin,
        );
        const copied = `${task.labels.length} label(s), ${Object.keys(task.fieldValues).length} field value(s), ${checklist} checklist item(s)`;
        return text(
          `${task.key} ${task.title} (${task.status}, ${task.priority} priority; ${copied})` +
            (skipped.length ? `. Left out: ${skipped.join(', ')}.` : '.'),
        );
      },
    ),
  );
}
