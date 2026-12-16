import {
  DatabaseView,
  DatabaseViewSnapshot,
  PageId,
  Property,
  PropertyId,
  PropertySnapshot,
  PropertyValue,
} from '@ariadne/contracts';
import { isDeepStrictEqual } from 'node:util';
import type { Databases } from '../databases/databases.ts';
import { AGENT_ORIGIN } from '../origins.ts';
import { RpcError } from '../rpc.ts';
import { z } from 'zod';

/** One row's values and title before the reply and after it. */
const RowDiff = z.object({
  id: PageId,
  title: z.object({ before: z.string(), after: z.string() }).optional(),
  values: z.array(
    z.object({
      property: PropertyId,
      before: PropertyValue.nullable(),
      after: PropertyValue.nullable(),
    }),
  ),
});
export type RowDiff = z.infer<typeof RowDiff>;

export const DATABASE_UNDO = [
  /**
   * Pages a reply added (rows, row templates, a database's copy); undo
   * moves them to the trash.
   */
  z.object({ kind: z.literal('rows-added'), ids: z.array(PageId) }),
  /** The template new rows start from, before and after; null for none. */
  z.object({
    kind: z.literal('default-template-set'),
    databaseId: PageId,
    before: PageId.nullable(),
    after: PageId.nullable(),
  }),
  z.object({ kind: z.literal('rows-updated'), rows: z.array(RowDiff) }),
  z.object({
    kind: z.literal('property-added'),
    propertyId: PropertyId,
    copied: z.string().optional(),
  }),
  z.object({ kind: z.literal('view-added'), view: DatabaseView }),
  z.object({
    kind: z.literal('view-changed'),
    before: DatabaseView,
    after: DatabaseView,
  }),
  z.object({ kind: z.literal('view-deleted'), snapshot: DatabaseViewSnapshot }),
  z.object({
    kind: z.literal('database-reordered'),
    databaseId: PageId,
    item: z.enum(['view', 'property']),
    id: z.string(),
    from: z.number().int().min(0),
    after: z.array(z.string()),
  }),
  /**
   * A property renamed or given a format (its shape before), or retyped
   * (`snapshot` holds its values before too).
   */
  z.object({
    kind: z.literal('property-changed'),
    property: Property,
    renamed: z.string(),
    snapshot: PropertySnapshot.nullable(),
    /** The values a retype left; undo keeps rows written to since. */
    left: z.array(z.object({ rowId: PageId, value: PropertyValue })).optional(),
    /** The property as the reply left it; undo leaves a later change alone. */
    after: Property.optional(),
  }),
  z.object({ kind: z.literal('property-deleted'), snapshot: PropertySnapshot }),
] as const;

export type DatabaseUndo = z.infer<(typeof DATABASE_UNDO)[number]>;

const KINDS = new Set<string>(
  DATABASE_UNDO.map((undo) => undo.shape.kind.value),
);

/** Whether `undo` takes back a change to a database. */
export const isDatabaseUndo = <U extends { kind: string }>(
  undo: U | DatabaseUndo,
): undo is DatabaseUndo => KINDS.has(undo.kind);

export function order(
  databases: Databases,
  databaseId: string,
  item: 'view' | 'property',
) {
  const items =
    item === 'view'
      ? databases.views.list(databaseId)
      : databases.propertiesOf(databaseId);
  return items.map((v) => v.id);
}

export function undoLayout(
  databases: Databases,
  undo: Extract<
    DatabaseUndo,
    {
      kind:
        'view-added' | 'view-changed' | 'view-deleted' | 'database-reordered';
    }
  >,
): void {
  switch (undo.kind) {
    case 'view-added':
    case 'view-changed': {
      const expected = undo.kind === 'view-added' ? undo.view : undo.after;
      const current = databases.views
        .list(expected.databaseId)
        .find((v) => v.id === expected.id);
      // Gone since: nothing to take back.
      if (!current) return;
      if (!isDeepStrictEqual(current, expected)) {
        throw new RpcError(
          'bad_request',
          `${current.name} has changed since. Change it back yourself`,
        );
      }
      if (undo.kind === 'view-added')
        databases.views.delete(expected.id, AGENT_ORIGIN);
      else databases.views.update(expected.id, undo.before, AGENT_ORIGIN);
      return;
    }
    case 'view-deleted': {
      const { view } = undo.snapshot;
      if (!databases.views.list(view.databaseId).some((v) => v.id === view.id))
        databases.views.restore(undo.snapshot, AGENT_ORIGIN);
      return;
    }
    case 'database-reordered': {
      const { databaseId, item, id, from, after } = undo;
      if (!isDeepStrictEqual(order(databases, databaseId, item), after)) {
        throw new RpcError(
          'bad_request',
          `The ${item}s have been reordered since. Move them back yourself`,
        );
      }
      const store = item === 'view' ? databases.views : databases.properties;
      store.move(id, from, AGENT_ORIGIN);
      return;
    }
  }
}
