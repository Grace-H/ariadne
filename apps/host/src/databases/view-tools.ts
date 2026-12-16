import {
  CALENDAR_RANGES,
  DATABASE_LAYOUTS,
  DatabaseViewName,
  DEFAULT_VIEW_SETTINGS,
  layoutDates,
  layoutGroups,
  PageId,
  TIMELINE_ZOOMS,
  TITLE_FIELD,
  type DatabaseViewSettings,
  type DatabaseLayout,
  type DatabaseQuery,
  type DatabaseView,
  type Property,
} from '@ariadne/contracts';
import {
  canDateBy,
  defaultDateBy,
  defaultGroupBy,
  groupsBy,
  today,
} from '@ariadne/database';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { AGENT_ORIGIN } from '../origins.ts';
import { PageError } from '../page-rows.ts';
import type { DatabaseToolsOptions } from './mcp.ts';
import type { Databases } from './databases.ts';
import { QueryShape, resolveQuery, type QueryInput } from './query-input.ts';
import { findProperty } from './row-input.ts';

/*
 * Views of a database for agents and the assistant (#997): what each view
 * shows, in words for get_database, the view query_database starts from,
 * and the tools that manage saved tabs.
 */

const text = (value: string) => ({
  content: [{ type: 'text' as const, text: value }],
});

/** A column's name: a property's, or Title. */
const nameOf = (properties: readonly Property[], id: string) =>
  id === TITLE_FIELD
    ? 'Title'
    : (properties.find((p) => p.id === id)?.name ?? undefined);

/** What a view shows, in one line. */
export function viewLine(
  view: DatabaseView,
  properties: readonly Property[],
): string {
  const { filter, sorts, hidden, layout, groupBy, subGroupBy, dateBy } =
    view.settings;
  const conditions = filter.items.reduce(
    (count, item) =>
      count + ('conditions' in item ? item.conditions.length : 1),
    0,
  );
  const by = [groupBy, subGroupBy].flatMap((id) =>
    id && layoutGroups(layout) ? (nameOf(properties, id) ?? []) : [],
  );
  const dated =
    layoutDates(layout) && dateBy ? nameOf(properties, dateBy) : undefined;
  const parts = [
    `${layout}${by.length > 0 ? ` grouped by ${by.join(', then ')}` : ''}${dated ? ` by ${dated}` : ''}`,
    conditions > 0
      ? `${conditions} filter${conditions === 1 ? '' : 's'} (${filter.join})`
      : 'every row',
  ];
  const sorted = sorts.flatMap((sort) => {
    const name = nameOf(properties, sort.property);
    return name ? [`${name} ${sort.direction}`] : [];
  });
  if (sorted.length > 0) parts.push(`sorted by ${sorted.join(', ')}`);
  const hides = hidden.flatMap((id) => nameOf(properties, id) ?? []);
  if (hides.length > 0) parts.push(`hides ${hides.join(', ')}`);
  return `- ${view.name} (id: ${view.id}): ${parts.join('; ')}`;
}

/** The view `ref` (an id or a name) of database `id`. */
export function findView(
  databases: Databases,
  id: string,
  ref: string,
): DatabaseView {
  const all = databases.views.list(id);
  const wanted = ref.trim().toLocaleLowerCase();
  const exact = all.find((view) => view.id === ref.trim());
  if (exact) return exact;
  const matches = all.filter(
    (view) => view.name.toLocaleLowerCase() === wanted,
  );
  if (matches.length > 1)
    throw new PageError(
      'Several views have that name. Use the view id from get_database.',
    );
  const [found] = matches;
  if (!found) {
    throw new PageError(
      `This database has no view ${ref}. Its views: ${all.map((v) => v.name).join(', ')}.`,
    );
  }
  return found;
}

/**
 * The query `input` asks for, starting from view `ref`'s filter and sorts
 * when it names one; a filter or sorts given win over the view's.
 */
export function queryFor(
  databases: Databases,
  table: { id: string; properties: readonly Property[] },
  input: QueryInput & { view?: string | undefined },
  now: string,
): DatabaseQuery {
  const { id, properties } = table;
  const asked = resolveQuery(properties, input, now);
  if (input.view === undefined) return asked;
  const { filter, sorts } = findView(databases, id, input.view).settings;
  return {
    filter: asked.filter ?? filter,
    sorts: asked.sorts ?? sorts,
    ...(asked.search === undefined ? {} : { search: asked.search }),
  };
}

/**
 * The date property `ref` names, for a calendar or timeline; its first
 * date (or created or edited time) when left out.
 */
function dateFor(
  properties: readonly Property[],
  ref: string | undefined,
  layout: DatabaseLayout,
): string | null {
  if (!layoutDates(layout)) return null;
  if (ref === undefined) return defaultDateBy(properties);
  const property = findProperty(properties, ref);
  if (!canDateBy(property.type)) {
    throw new PageError(
      `${property.name} can't place rows in time: pick a date, created time or edited time property.`,
    );
  }
  return property.id;
}

/**
 * The property `ref` names, if rows can be grouped by it; when omitted,
 * keep the saved group or use the layout's default.
 */
function groupFor(
  properties: readonly Property[],
  ref: string | null | undefined,
  fallback: string | null,
): string | null {
  if (ref === undefined) return fallback;
  if (ref === null) return null;
  const property = findProperty(properties, ref);
  if (!groupsBy(property)) {
    throw new PageError(
      `${property.name} can't group rows: pick a select, multi-select, status, checkbox, date or person property, or a formula that gives a checkbox or date.`,
    );
  }
  return property.id;
}

const target = z.object({
  database_id: PageId,
  view: z.string().trim().min(1).max(100),
});
const settings = {
  filter: QueryShape.filter,
  sorts: QueryShape.sorts,
  hide: z.array(z.string().max(100)).max(100).optional(),
  layout: z.enum(DATABASE_LAYOUTS).optional(),
  group_by: z.string().max(100).nullable().optional(),
  sub_group_by: z.string().max(100).nullable().optional(),
  date_by: z.string().max(100).optional(),
  calendar_range: z.enum(CALENDAR_RANGES).optional(),
  timeline_zoom: z.enum(TIMELINE_ZOOMS).optional(),
};
const create = z.object({
  database_id: PageId,
  name: z.string().max(60),
  ...settings,
});
const update = z.object({
  ...target.shape,
  name: create.shape.name.optional(),
  ...settings,
});
const move = z.object({ ...target.shape, to: z.number().int().min(0) });

function viewName(name: string) {
  const named = DatabaseViewName.safeParse(name);
  if (!named.success) throw new PageError('Give the view a name.');
  return named.data;
}

type ViewInput = z.infer<typeof create> | z.infer<typeof update>;

function grouping(
  properties: Property[],
  input: ViewInput,
  before: DatabaseViewSettings,
  layout: DatabaseLayout,
) {
  const board = layout === 'board' && before.layout !== 'board';
  const groupBy = groupFor(
    properties,
    input.group_by,
    before.groupBy ?? (board ? defaultGroupBy(properties) : null),
  );
  const subGroupBy = groupFor(
    properties,
    input.sub_group_by,
    input.group_by === null ? null : before.subGroupBy,
  );
  if (subGroupBy && subGroupBy === groupBy) {
    throw new PageError(
      'Sub-group by another property than the one the view groups by.',
    );
  }

  return { groupBy, subGroupBy };
}

function viewSettings(
  properties: Property[],
  input: ViewInput,
  before = DEFAULT_VIEW_SETTINGS,
): DatabaseViewSettings {
  const layout = input.layout ?? before.layout;
  const query = resolveQuery(properties, input, today());
  return {
    ...before,
    filter: query.filter ?? before.filter,
    sorts: query.sorts ?? before.sorts,
    hidden:
      input.hide?.map((ref) => findProperty(properties, ref).id) ??
      before.hidden,
    layout,
    ...grouping(properties, input, before, layout),
    dateBy:
      input.date_by === undefined && (before.dateBy || layout === before.layout)
        ? before.dateBy
        : dateFor(properties, input.date_by, layout),
    calendarRange: input.calendar_range ?? before.calendarRange,
    timelineZoom: input.timeline_zoom ?? before.timelineZoom,
  };
}

export function registerViewTools(
  server: McpServer,
  { databases, guard }: DatabaseToolsOptions,
): void {
  const { views } = databases;
  const find = (input: z.infer<typeof target>) =>
    findView(databases, input.database_id, input.view);
  server.registerTool(
    'create_view',
    {
      title: 'Create view',
      description:
        'Save a view of a database: a tab above its rows with its own filter and sorts, as query_database takes them, and the properties it hides. It shows as a table, as a board, list or gallery of cards, or by a date as a calendar or timeline; a board or list can group its rows by a select, multi-select, status, checkbox, date or person property (a board needs one; it takes the first status or select when left out), and a board can split its columns again into lanes. A calendar or timeline places rows by `date_by`, a date, created time or edited time property (the first date when left out); a timeline draws a date range as a bar. A calendar shows a `calendar_range` of a month or a week, a timeline a `timeline_zoom` of days, weeks or months. Returns its id; read its rows with query_database and `view`.',
      inputSchema: create.shape,
    },
    guard((input: z.infer<typeof create>) => {
      const properties = databases.propertiesOf(input.database_id);
      const view = views.create(
        input.database_id,
        {
          name: viewName(input.name),
          settings: viewSettings(properties, input),
        },
        AGENT_ORIGIN,
      );
      return text(
        `Created view “${view.name}” (id: ${view.id}).\n${viewLine(view, properties)}`,
      );
    }),
  );
  server.registerTool(
    'update_view',
    {
      title: 'Update view',
      description:
        'Change a database view by name or id. Only supplied settings change. Use filter and sorts as in query_database, hide for the full list of hidden properties, and layout and grouping as in create_view. Clear sorts or hide with [], filter with {join:"and",items:[]}, or grouping with null.',
      inputSchema: update.shape,
    },
    guard((input: z.infer<typeof update>) => {
      const before = find(input);
      const properties = databases.propertiesOf(before.databaseId);
      const view = views.update(
        before.id,
        {
          name: input.name === undefined ? before.name : viewName(input.name),
          settings: viewSettings(properties, input, before.settings),
        },
        AGENT_ORIGIN,
      );
      return text(viewLine(view, properties));
    }),
  );
  server.registerTool(
    'move_view',
    {
      title: 'Move view',
      description:
        'Move a database view by name or id to tab index to (0 is first). Returns the new order.',
      inputSchema: move.shape,
    },
    guard((input: z.infer<typeof move>) => {
      const id = find(input).id;
      const list = views.move(id, input.to, AGENT_ORIGIN);
      const at = list.findIndex((v) => v.id === id);
      const clamped =
        input.to > at ? ` (index ${input.to} is past the end)` : '';
      return text(
        `Moved ${list[at]?.name ?? 'the view'} to index ${at}${clamped}. Views now: ${list.map((v) => v.name).join(', ')}.`,
      );
    }),
  );
  server.registerTool(
    'duplicate_view',
    {
      title: 'Duplicate view',
      description:
        'Copy a database view by name or id, including all its settings, to a new tab next to it.',
      inputSchema: target.shape,
    },
    guard((input: z.infer<typeof target>) => {
      const copy = views.duplicate(find(input).id, AGENT_ORIGIN);
      return text(`Created view “${copy.name}” (id: ${copy.id}).`);
    }),
  );
  server.registerTool(
    'delete_view',
    {
      title: 'Delete view',
      description:
        'Delete a database view by name or id, keeping its rows. The last view must stay.',
      inputSchema: target.shape,
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    guard((input: z.infer<typeof target>) => {
      const { view } = views.delete(find(input).id, AGENT_ORIGIN);
      return text(`Deleted view “${view.name}”.`);
    }),
  );
}
