import {
  type Property,
  type PropertySnapshot,
  type PropertyValue,
  isSetByAriadne,
  rollupSetUp,
  type ConversationRef,
} from '@ariadne/contracts';
import { createHash } from 'node:crypto';
import {
  order,
  undoLayout,
  type DatabaseUndo,
  type RowDiff,
} from './database-undo.ts';
import type { Databases } from '../databases/databases.ts';
import { findView } from '../databases/view-tools.ts';
import { findProperty } from '../databases/row-input.ts';
import { AGENT_ORIGIN } from '../origins.ts';
import type { PageStore } from '../pages.ts';
import { RpcError } from '../rpc.ts';
import type { NewChange } from './changes.ts';
import { field } from './tools.ts';

/*
 * What the chat's database tools change, with what takes it back (#935).
 * Like page and task changes, undo puts back only what still holds what the
 * reply left: a value someone changed again since stays as they left it.
 */

interface Stores {
  pages: PageStore;
  databases?: Databases | undefined;
}

type Loaded = { pages: PageStore; databases: Databases };

/** Looks before a call; the function it returns looks after and says what changed. */
type Watcher = (stores: Stores, args: unknown) => () => NewChange | undefined;

const ref = (pages: PageStore, id: string): ConversationRef => ({
  kind: 'page',
  id,
  title: pages.list().find((p) => p.id === id)?.title || 'Untitled',
});

/** Rows the model named in a call's `rows`, by their `id`. */
const rowIds = (args: unknown): string[] => {
  const rows = (args as { rows?: unknown } | null)?.rows;
  return (Array.isArray(rows) ? rows : [])
    .map((row) => field(row, 'id'))
    .filter((id) => id !== undefined);
};

/** A row as undo compares it: its title, and the values people set. */
interface RowNow {
  title: string;
  /** By property id, for every property people set, none as null. */
  values: Record<string, PropertyValue | null>;
  databaseId: string;
}

/** Each row's title and values now, for the rows that are rows. */
function rowsNow(
  { pages, databases }: Loaded,
  ids: readonly string[],
): Map<string, RowNow> {
  const titles = new Map(pages.list().map((p) => [p.id, p.title]));
  const found = new Map<string, RowNow>();
  for (const id of ids) {
    const row = databases.rows.row(id);
    if (!row) continue;
    const values = Object.fromEntries(
      row.properties
        .filter((p) => !isSetByAriadne(p.type))
        .map((p) => [p.id, row.values[p.id] ?? null]),
    );
    found.set(id, {
      title: titles.get(id) ?? '',
      values,
      databaseId: row.databaseId,
    });
  }
  return found;
}

/** The property a call names, as it is before the call; undefined if none. */
function namedProperty(databases: Databases, args: unknown) {
  try {
    const { properties } = databases.table(field(args, 'database_id') ?? '');
    return findProperty(properties, field(args, 'property') ?? '');
  } catch {
    // No such database or property: the call fails and changes nothing.
    return undefined;
  }
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Watches rows `ids` for value changes: by update_rows, or by front matter
 * that append_to_page sets on a row (#935).
 */
export function watchRows(
  { pages, databases }: Stores,
  ids: readonly string[],
): () => NewChange | undefined {
  if (!databases) return () => undefined;
  const before = rowsNow({ pages, databases }, ids);
  return () => {
    const after = rowsNow({ pages, databases }, ids);
    const rows = [...before].flatMap(([id, was]) => {
      const now = after.get(id);
      return now ? diff(id, was, now) : [];
    });
    const databaseId = [...before.values()][0]?.databaseId;
    if (rows.length === 0 || !databaseId) return undefined;
    return {
      ref: ref(pages, databaseId),
      summary: `Changed ${plural(rows.length, 'row')} of`,
      undo: { kind: 'rows-updated', rows },
    };
  };
}

/** Watches a call's database for pages it adds under it: rows or templates. */
function added(summary: (count: number) => string): Watcher {
  return ({ pages }, args) => {
    const databaseId = field(args, 'database_id') ?? '';
    const children = () =>
      pages.list().filter((p) => p.parentId === databaseId);
    const before = new Set(children().map((p) => p.id));
    return () => {
      const ids = children()
        .filter((p) => !before.has(p.id))
        .map((p) => p.id);
      if (ids.length === 0) return undefined;
      return {
        ref: ref(pages, databaseId),
        summary: summary(ids.length),
        undo: { kind: 'rows-added', ids },
      };
    };
  };
}

/** Watches which template a call's database starts new rows from. */
const watchDefault: Watcher = ({ pages, databases }, args) => {
  const databaseId = field(args, 'database_id') ?? '';
  const now = () =>
    databases && tryOr(() => databases.templates.list(databaseId).defaultId);
  const before = now();
  return () => {
    const after = now();
    if (before === undefined || after === undefined || after === before) {
      return undefined;
    }
    return {
      ref: ref(pages, databaseId),
      summary: 'Changed the default template of',
      undo: { kind: 'default-template-set', databaseId, before, after },
    };
  };
};

/** Watches for a database a call makes: a copy or an import. */
function madeDatabase(
  summary: (pages: PageStore, args: unknown) => string,
): Watcher {
  return ({ pages }, args) => {
    const before = new Set(pages.list().map((p) => p.id));
    const said = summary(pages, args);
    return () => {
      const made = pages.list().filter((p) => !before.has(p.id));
      // The database is the one new page whose parent is not new too.
      const database = made.find(
        (p) => p.isDatabase && !made.some((q) => q.id === p.parentId),
      );
      if (!database) return undefined;
      return {
        ref: ref(pages, database.id),
        summary: said,
        undo: { kind: 'rows-added', ids: [database.id] },
      };
    };
  };
}

// Copies start with values. Keep a digest so Undo can recognise later edits
// without writing a second copy of the entire column into the conversation.
function fingerprint({ property, values }: PropertySnapshot) {
  return createHash('sha256')
    .update(
      JSON.stringify([property, isSetByAriadne(property.type) ? [] : values]),
    )
    .digest('hex');
}
const watchPropertyAdded: Watcher = ({ pages, databases }, args) => {
  const databaseId = field(args, 'database_id') ?? '';
  const ids = () => {
    try {
      return databases?.propertiesOf(databaseId) ?? [];
    } catch {
      // Not a database: the call fails and adds nothing.
      return [];
    }
  };
  const copy = field(args, 'property') !== undefined;
  const before = new Set(ids().map((p) => p.id));
  return () => {
    const added = ids().find((p) => !before.has(p.id));
    return (
      added && {
        ref: ref(pages, databaseId),
        summary: `Added the property ${added.name} to`,
        undo: {
          kind: 'property-added',
          propertyId: added.id,
          ...(copy && databases
            ? { copied: fingerprint(databases.properties.snapshot(added.id)) }
            : {}),
        },
      }
    );
  };
};

const watchView: Watcher = ({ pages, databases }, args) => {
  if (!databases) return () => undefined;
  const id = field(args, 'database_id') ?? '';
  const before = tryOr(() => databases.views.list(id));
  if (!before) return () => undefined;
  const name = field(args, 'view');
  const target = name && tryOr(() => findView(databases, id, name));
  return () => {
    const after = databases.views.list(id);
    const view = after.find((v) => !before.some((old) => old.id === v.id));
    if (view)
      return {
        ref: ref(pages, id),
        summary: `Added view ${view.name} to`,
        undo: { kind: 'view-added', view },
      };
    if (!target) return undefined;
    const now = after.find((v) => v.id === target.id);
    if (!now)
      return {
        ref: ref(pages, id),
        summary: `Deleted view ${target.name} from`,
        undo: {
          kind: 'view-deleted',
          snapshot: {
            view: target,
            position: before.findIndex((v) => v.id === target.id),
          },
        },
      };
    if (same(target, now)) return undefined;
    return {
      ref: ref(pages, id),
      summary: `Changed view ${target.name} of`,
      undo: { kind: 'view-changed', before: target, after: now },
    };
  };
};

function watchMove(item: 'view' | 'property'): Watcher {
  return ({ pages, databases }, args) => {
    if (!databases) return () => undefined;
    const databaseId = field(args, 'database_id') ?? '';
    const name = field(args, item) ?? '';
    const target = tryOr(() =>
      item === 'view'
        ? findView(databases, databaseId, name)
        : findProperty(databases.propertiesOf(databaseId), name),
    );
    if (!target) return () => undefined;
    const from = order(databases, databaseId, item).indexOf(target.id);
    return () => {
      const after = order(databases, databaseId, item);
      if (after.indexOf(target.id) === from) return undefined;
      return {
        ref: ref(pages, databaseId),
        summary: `Moved ${item} ${target.name} in`,
        undo: {
          kind: 'database-reordered',
          databaseId,
          item,
          id: target.id,
          from,
          after,
        },
      };
    };
  };
}

export const DATABASE_WATCHERS: Record<string, Watcher | undefined> = {
  add_rows: added((count) => `Added ${plural(count, 'row')} to`),
  add_row_from_template: added((count) => `Added ${plural(count, 'row')} to`),
  create_template: added(() => 'Added a row template to'),
  set_default_template: watchDefault,
  duplicate_database: madeDatabase(
    (pages, args) =>
      `Duplicated ${ref(pages, field(args, 'id') ?? '').title} as`,
  ),
  import_csv: madeDatabase(() => 'Imported a CSV as'),
  update_rows: (stores, args) => watchRows(stores, rowIds(args)),
  add_property: watchPropertyAdded,
  duplicate_property: watchPropertyAdded,
  duplicate_rows: added((count) => `Duplicated ${plural(count, 'row')} in`),
  create_view: watchView,
  duplicate_view: watchView,
  update_view: watchView,
  delete_view: watchView,
  move_view: watchMove('view'),
  move_property: watchMove('property'),
  change_property: ({ pages, databases }, args) => {
    const property = databases && namedProperty(databases, args);
    if (!databases || !property) return () => undefined;
    const retype = field(args, 'type');
    const snapshot =
      retype && retype !== property.type
        ? databases.properties.snapshot(property.id)
        : null;
    return () => {
      const now = databases
        .table(property.databaseId)
        .properties.find((p) => p.id === property.id);
      if (!now || JSON.stringify(now) === JSON.stringify(property)) {
        return undefined;
      }
      return {
        ref: ref(pages, property.databaseId),
        summary: `Changed the property ${property.name} of`,
        undo: {
          kind: 'property-changed',
          property,
          renamed: now.name,
          snapshot: now.type === property.type ? null : snapshot,
          after: now,
          ...(now.type === property.type
            ? {}
            : {
                // Unreadable: no row counts as unchanged, so none is overwritten.
                left:
                  tryOr(() => databases.properties.snapshot(now.id))?.values ??
                  [],
              }),
        },
      };
    };
  },
  delete_property: ({ pages, databases }, args) => {
    const property = databases && namedProperty(databases, args);
    if (!databases || !property) return () => undefined;
    const snapshot = databases.properties.snapshot(property.id);
    return () => {
      const gone = !databases
        .table(property.databaseId)
        .properties.some((p) => p.id === property.id);
      if (!gone) return undefined;
      return {
        ref: ref(pages, property.databaseId),
        summary: `Deleted the property ${property.name} from`,
        undo: { kind: 'property-deleted', snapshot },
      };
    };
  },
};

/** What a reply changed in one row; nothing when it changed nothing. */
function diff(id: string, was: RowNow, now: RowNow): RowDiff[] {
  // Only properties there before and after: a reply adds and deletes
  // properties with tools of their own.
  const keys = Object.keys(was.values).filter((key) => key in now.values);
  const values = keys
    .map((property) => ({
      property,
      before: was.values[property] ?? null,
      after: now.values[property] ?? null,
    }))
    .filter(
      ({ before, after }) => JSON.stringify(before) !== JSON.stringify(after),
    );
  const title =
    was.title === now.title
      ? {}
      : { title: { before: was.title, after: now.title } };
  return values.length > 0 || 'title' in title
    ? [{ id, ...title, values }]
    : [];
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Takes back one database change a reply made. Made as an agent's change,
 * like the chat's own, so every window hears of it.
 */
export function undoDatabase(
  { pages, databases }: Stores,
  undo: DatabaseUndo,
): void {
  if (!databases)
    throw new RpcError('bad_request', 'databases are not available');
  switch (undo.kind) {
    case 'rows-added': {
      const live = new Set(pages.list().map((p) => p.id));
      // Already in the trash is as good as undone.
      for (const id of undo.ids)
        if (live.has(id)) pages.delete(id, AGENT_ORIGIN);
      return;
    }
    case 'rows-updated':
      undoRows({ pages, databases }, undo.rows);
      return;
    case 'default-template-set': {
      const { templates } = databases;
      // Changed again since, or its template gone: leave it as it is.
      if (tryOr(() => templates.list(undo.databaseId).defaultId) !== undo.after)
        return;
      tryOr(() => templates.setDefault(undo.databaseId, undo.before));
      return;
    }
    case 'property-added':
      return undoAddedProperty(databases, undo);
    case 'property-changed':
      undoPropertyChange(databases, undo);
      return;
    case 'property-deleted':
      // Already back is as good as undone.
      if (tryOr(() => databases.properties.snapshot(undo.snapshot.property.id)))
        return;
      databases.properties.restore(undo.snapshot, AGENT_ORIGIN);
      return;
    default:
      return undoLayout(databases, undo);
  }
}

function undoAddedProperty(
  databases: Databases,
  undo: Extract<DatabaseUndo, { kind: 'property-added' }>,
): void {
  const snapshot = tryOr(() => databases.properties.snapshot(undo.propertyId));
  if (!snapshot) return;
  // Someone filled it in since: deleting it would lose their values.
  if (
    undo.copied
      ? fingerprint(snapshot) !== undo.copied
      : snapshot.values.length > 0
  ) {
    throw new RpcError(
      'bad_request',
      `${snapshot.property.name} ${undo.copied ? 'has changed since it was copied' : 'has values now'}. Delete it yourself if you want it gone`,
    );
  }
  databases.properties.delete(undo.propertyId, AGENT_ORIGIN);
}

/** `read()`, or undefined when what it reads is gone. */
function tryOr<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    // Gone since: nothing to take back.
    return undefined;
  }
}

/** Puts back the values and titles that still hold what the reply set. */
function undoRows(
  { pages, databases }: Loaded,
  rows: readonly RowDiff[],
): void {
  const now = rowsNow(
    { pages, databases },
    rows.map((row) => row.id),
  );
  const changes = rows.flatMap((row) => {
    const current = now.get(row.id);
    if (!current) return [];
    const { title } = row;
    if (title?.after === current.title) {
      pages.rename(row.id, title.before, AGENT_ORIGIN);
    }
    const values = Object.fromEntries(
      row.values
        .filter(
          ({ property, after }) =>
            property in current.values && same(current.values[property], after),
        )
        .map(({ property, before }) => [property, before]),
    );
    return Object.keys(values).length > 0 ? [{ rowId: row.id, values }] : [];
  });
  if (changes.length > 0) databases.rows.setValues(changes, AGENT_ORIGIN);
}

function undoPropertyChange(
  databases: Databases,
  undo: Extract<DatabaseUndo, { kind: 'property-changed' }>,
): void {
  if (undo.snapshot) {
    if (undo.left) {
      databases.properties.undoRetype(undo.snapshot, undo.left, AGENT_ORIGIN);
    } else databases.properties.restore(undo.snapshot, AGENT_ORIGIN);
    return;
  }
  const { property } = undo;
  const now = tryOr(() => databases.properties.snapshot(property.id))?.property;
  if (!now) return;
  // A formula or rollup changed again since stays as it was left.
  const { after } = undo;
  const holds = (read: (p: Property) => unknown) =>
    !after || same(read(now), read(after));
  databases.properties.change(
    property.id,
    {
      ...(now.name === undo.renamed ? { name: property.name } : {}),
      ...(property.type === 'formula' &&
      property.options.formula &&
      holds((p) => p.options.formula?.expression)
        ? { formula: property.options.formula.expression }
        : {}),
      ...(property.type === 'rollup' &&
      property.options.rollup &&
      holds((p) => p.options.rollup && rollupSetUp(p.options.rollup))
        ? { rollup: rollupSetUp(property.options.rollup) }
        : {}),
      ...(property.type === 'number'
        ? {
            options: {
              ...(property.options.numberFormat
                ? { numberFormat: property.options.numberFormat }
                : {}),
              ...(property.options.currency
                ? { currency: property.options.currency }
                : {}),
            },
          }
        : {}),
    },
    AGENT_ORIGIN,
  );
}
