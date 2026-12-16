import {
  DEFAULT_VIEW_FILTERS,
  SavedViewName,
  SavedViewSettings,
  type SavedView,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ProjectRef } from '../../mcp-projects.ts';
import type { PlanningTools } from './labels-fields.ts';
import { failure, text } from './text.ts';

const Create = {
  project: ProjectRef.optional(),
  name: SavedViewName,
  layout: SavedViewSettings.shape.layout,
  filter: SavedViewSettings.shape.filter,
  sorts: SavedViewSettings.shape.sorts,
  filters: SavedViewSettings.shape.filters
    .partial()
    .optional()
    .describe(
      'Use ids for label and epic, a sprint id, current or none for sprint, a milestone id or none for milestone, or any for no filter. Default sort is manual.',
    ),
  table: SavedViewSettings.shape.table.optional(),
  dateBy: SavedViewSettings.shape.dateBy.describe(
    'Calendar and timeline: the Date property that places tasks (a property id, or null for Due).',
  ),
  calendarRange: SavedViewSettings.shape.calendarRange,
  timelineZoom: SavedViewSettings.shape.timelineZoom,
};
type ViewArgs = z.infer<z.ZodObject<typeof Create>>;

function line(view: SavedView): string {
  return `${view.name} (id: ${view.id}, project: ${view.projectId ?? 'all tasks'}) ${JSON.stringify(view.settings)}`;
}

/** A message naming a label, epic or sprint id the filters use that does not exist. */
function unknownIds(
  tasks: PlanningTools['tasks'],
  filters: ViewArgs['filters'],
): string | undefined {
  if (!filters) return undefined;
  const open = (value: string | undefined) =>
    value && !['any', 'none', 'current'].includes(value) ? value : undefined;
  const label = open(filters.label);
  if (label && !tasks.labels().some((l) => l.id === label))
    return `No label has id ${label}. Get ids from list_labels.`;
  const sprint = open(filters.sprint);
  if (sprint && !tasks.sprints.list().some((s) => s.id === sprint))
    return `No sprint has id ${sprint}. Get ids from list_sprints.`;
  const milestone = open(filters.milestone);
  if (milestone && !tasks.milestones.list().some((m) => m.id === milestone))
    return `No milestone has id ${milestone}. Get ids from list_milestones.`;
  const epic = open(filters.epic);
  if (epic)
    try {
      tasks.get(epic);
    } catch {
      return `No epic has id ${epic}.`;
    }
  return undefined;
}

export function registerViews(
  server: McpServer,
  { tasks, scope, origin, guard }: PlanningTools,
): void {
  server.registerTool(
    'list_saved_views',
    {
      description:
        'List saved task views and their settings, optionally in just one project.',
      inputSchema: { project: ProjectRef.optional() },
      annotations: { readOnlyHint: true },
    },
    guard(({ project }: { project?: string | undefined }) => {
      const owner = scope(project);
      const views = tasks.views
        .list()
        .filter((v) => !owner || v.projectId === owner.id);
      return text(views.map(line).join('\n') || 'No saved task views yet.');
    }),
  );
  server.registerTool(
    'create_saved_view',
    {
      description:
        'Save a named task view as a tab for a project, or for all tasks when project is omitted. Copy filter, sorts and table settings from list_saved_views or omit them for defaults.',
      inputSchema: Create,
    },
    guard(
      ({
        project,
        name,
        layout,
        filters,
        table,
        filter,
        sorts,
        dateBy,
        calendarRange,
        timelineZoom,
      }: ViewArgs) => {
        const unknown = unknownIds(tasks, filters);
        if (unknown) return failure(unknown);
        const settings = SavedViewSettings.parse({
          layout,
          filter,
          sorts,
          dateBy,
          calendarRange,
          timelineZoom,
          filters: { ...DEFAULT_VIEW_FILTERS, ...filters },
          table: table ?? { order: [], hidden: [] },
        });
        return text(
          line(
            tasks.views.create(
              { name, projectId: scope(project)?.id ?? null, settings },
              origin,
            ),
          ),
        );
      },
    ),
  );
}
