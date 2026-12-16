import {
  canRetypeFrom,
  canRetypeTo,
  isLinkType,
  convertProperty,
  DATABASE_FULL_TEXT,
  FieldChoiceName,
  isSetByAriadne,
  MAX_DATABASE_PROPERTIES,
  MAX_PROPERTY_CHOICES,
  PropertyName,
  propertyValueProblem,
  rollupSetUp,
  type Property,
  type PropertyOptions,
  type PropertySnapshot,
  type PropertyType,
  type RollupInput,
  type RowValue,
} from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { properties } from '../db/databases-schema.ts';
import type { WorkspaceDb } from '../db/index.ts';
import { now, PageError, type Tx } from '../page-rows.ts';
import type { DatabaseChange } from './properties.ts';
import { oneWay, repair, unpair } from './relation-pairs.ts';
import { reconcile } from './relation-reconcile.ts';
import { formulaOptions, formulaSetUp, renameInFormulas } from './formulas.ts';
import { rollupOptions } from './rollups.ts';
import { requireUndoable } from './undo-limits.ts';
import { giveIds, propertiesOf, requireProperty } from './row-values.ts';
import { sameName } from './row-input.ts';
import { requireValueTable, type ValueTable } from './value-tables.ts';

/*
 * Renaming, retyping, duplicating, moving and deleting a database's
 * properties (#934). Each change that can lose values hands back a snapshot
 * of the property as it was, and `restore` puts one back, so Undo brings
 * back every value a retype or a delete took.
 */

type NumberOptions = Pick<PropertyOptions, 'numberFormat' | 'currency'>;

export interface PropertyChange {
  name?: string | undefined;
  type?: PropertyType | undefined;
  options?: NumberOptions | undefined;
  /** A rollup's new relation, related property or function (#1140). */
  rollup?: RollupInput | undefined;
  /** A formula's new words (#913). */
  formula?: string | undefined;
}

export interface ChangedProperty {
  property: Property;
  /** The property and its values before a retype; null when none changed. */
  before: PropertySnapshot | null;
  /** Rows whose value the new type couldn't hold. */
  lost: number;
  /**
   * The values the change left, so Undo can tell a row someone wrote to
   * since from one still as the change left it; empty when none changed.
   */
  left: RowValue[];
}

/** What undoing a retype did: the property back, and rows left as written since. */
export interface UndoneRetype {
  property: Property;
  /** Rows whose value changed after the retype, so Undo kept it. */
  skipped: number;
}

const sameValue = (
  a: RowValue['value'] | undefined,
  b: RowValue['value'] | undefined,
) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The values rows were given since a retype, as values of the type it is
 * undone to; a choice they need that the old type lacks is added to
 * `back`. Values that can't be held come back left out.
 */
function carryBack(
  from: Property,
  back: Property,
  written: readonly RowValue[],
): RowValue[] {
  if (written.length === 0) return [];
  const converted = convertProperty(
    from,
    {
      type: back.type,
      options:
        back.type === 'number'
          ? {
              ...(back.options.numberFormat
                ? { numberFormat: back.options.numberFormat }
                : {}),
              ...(back.options.currency
                ? { currency: back.options.currency }
                : {}),
            }
          : undefined,
    },
    written,
    randomUUID,
  );
  const made = converted.options.choices;
  if (!made) return converted.values;
  const known = back.options.choices ?? [];
  const byName = new Map(known.map((c) => [c.name.toLowerCase(), c.id]));
  const ids = new Map<string, string | null>();
  const added: typeof known = [];
  for (const choice of made) {
    const hit = byName.get(choice.name.toLowerCase());
    if (hit) ids.set(choice.id, hit);
    else if (known.length + added.length < MAX_PROPERTY_CHOICES) {
      added.push(choice);
      ids.set(choice.id, choice.id);
    } else ids.set(choice.id, null);
  }
  back.options = { ...back.options, choices: [...known, ...added] };
  return converted.values.flatMap(({ rowId, value }) => {
    const mapped = Array.isArray(value)
      ? value.flatMap((v) => ids.get(v) ?? [])
      : typeof value === 'string'
        ? (ids.get(value) ?? null)
        : null;
    return mapped === null || (Array.isArray(mapped) && mapped.length === 0)
      ? []
      : [{ rowId, value: mapped }];
  });
}

/** Where `property`'s values live: its database's rows or its project's tasks. */
const valuesFor = (tx: Tx, property: Pick<Property, 'databaseId'>) =>
  requireValueTable(tx, property.databaseId);

/** Writes positions 0, 1, 2… in the order of `ids`. */
function writeOrder(tx: Tx, ids: readonly string[]): void {
  ids.forEach((id, position) => {
    tx.update(properties).set({ position }).where(eq(properties.id, id)).run();
  });
}

/** `base`, or `base 2`, `base 3`… so no other property has its name. */
function freeName(others: readonly Property[], base: string): string {
  const taken = (name: string) => others.some((p) => sameName(p.name, name));
  if (!taken(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = ` ${n}`;
    const name = base.slice(0, 100 - suffix.length).trimEnd() + suffix;
    if (!taken(name)) return name;
  }
}

function snapshotOf(tx: Tx, property: Property): PropertySnapshot {
  const order = propertiesOf(tx, property.databaseId);
  return {
    property,
    position: Math.max(
      0,
      order.findIndex((p) => p.id === property.id),
    ),
    values: valuesFor(tx, property).all(tx, property.id),
  };
}

/** Why `snapshot`'s property can't come back as it is, if it can't. */
function snapshotProblem({ property }: PropertySnapshot): string | undefined {
  if (!PropertyName.safeParse(property.name).success) {
    return 'That property has no usable name.';
  }
  const choices = property.options.choices ?? [];
  if (
    choices.length > MAX_PROPERTY_CHOICES ||
    choices.some((c) => !FieldChoiceName.safeParse(c.name).success)
  ) {
    return `${property.name} has options Ariadne can't keep.`;
  }
  return undefined;
}

/** The snapshot's values that still fit: rows of its database, valid values. */
function restorable(
  tx: Tx,
  table: ValueTable,
  { property, values }: PropertySnapshot,
): RowValue[] {
  const rows = new Set(table.rowIds(tx));
  const seen = new Set<string>();
  return values.filter(({ rowId, value }) => {
    if (!rows.has(rowId) || seen.has(rowId)) return false;
    seen.add(rowId);
    if (property.type === 'id') {
      return typeof value === 'number' && Number.isInteger(value) && value > 0;
    }
    if (isSetByAriadne(property.type)) return false;
    return propertyValueProblem(property, value) === undefined;
  });
}

export class PropertyChangeStore {
  #db: WorkspaceDb;
  #changed: (change: DatabaseChange) => void;

  constructor(db: WorkspaceDb, changed: (change: DatabaseChange) => void) {
    this.#db = db;
    this.#changed = changed;
  }

  #tell(databaseId: string, origin: unknown): void {
    this.#changed({ databaseId, rows: null, origin });
  }

  /** Property `id` as it is, with every row's value, as Undo keeps it. */
  snapshot(id: string): PropertySnapshot {
    return this.#db.transaction((tx) =>
      snapshotOf(tx, requireProperty(tx, id)),
    );
  }

  /** How many values changing property `id` to `type` would lose. */
  previewRetype(id: string, type: PropertyType): { lost: number } {
    return this.#db.transaction((tx) => {
      const property = requireProperty(tx, id);
      if (type === property.type) return { lost: 0 };
      requireRetypable(property, type);
      const { lost } = convertProperty(
        property,
        { type },
        valuesFor(tx, property).all(tx, id),
        randomUUID,
      );
      return { lost };
    });
  }

  /** Renames property `id`, retypes it or sets a number's format. */
  change(
    id: string,
    { name, type, options, rollup, formula }: PropertyChange,
    origin?: unknown,
  ): ChangedProperty {
    const { result, changed } = this.#db.transaction((tx) => {
      const property = requireProperty(tx, id);
      const own = propertiesOf(tx, property.databaseId);
      const others = own.filter((p) => p.id !== id);
      if (name !== undefined && name !== property.name) {
        if (others.some((p) => sameName(p.name, name))) {
          throw new PageError(`This database already has ${name}.`);
        }
      }
      const result = retype(tx, property, { type, options });
      const next: Property = {
        ...result.property,
        name: name ?? property.name,
      };
      if (rollup) {
        if (next.type !== 'rollup') {
          throw new PageError(`${property.name} is no rollup.`);
        }
        next.options = rollupOptions(tx, own, rollup);
      }
      if (formula !== undefined) {
        if (next.type !== 'formula') {
          throw new PageError(`${property.name} is no formula.`);
        }
        next.options = formulaOptions(own, formula, next, next.options);
      }
      if (next.name !== property.name) {
        // Formulas that read it by name keep reading it.
        renameInFormulas(tx, own, { id, from: property.name, to: next.name });
      }
      tx.update(properties)
        .set({
          name: next.name,
          type: next.type,
          options: next.options,
          ...(result.before ? { fill: null } : {}),
        })
        .where(eq(properties.id, id))
        .run();
      if (result.before && next.type === 'id') {
        giveIds(tx, next.databaseId);
        // The numbers just given are what the change left.
        result.left = valuesFor(tx, next).all(tx, id);
      }
      return {
        result: { ...result, property: next },
        changed: JSON.stringify(next) !== JSON.stringify(property),
      };
    });
    if (changed) this.#tell(result.property.databaseId, origin);
    const { type: now } = result.property;
    if (now !== 'rollup' && now !== 'formula') return result;
    // Answers with what the rollup's or formula's values are now.
    const known = this.#db.transaction((tx) =>
      propertiesOf(tx, result.property.databaseId).find((p) => p.id === id),
    );
    return { ...result, property: known ?? result.property };
  }

  /** Copies property `id` and its values, right after it, as `Name 2`. */
  duplicate(id: string, origin?: unknown): Property {
    const copy = this.#db.transaction((tx) => {
      const property = requireProperty(tx, id);
      const order = propertiesOf(tx, property.databaseId);
      if (order.length >= MAX_DATABASE_PROPERTIES) {
        throw new PageError(DATABASE_FULL_TEXT);
      }
      // New option ids, so the copy's options change apart from the first's.
      const ids = new Map<string, string>();
      const choices = property.options.choices?.map((choice) => {
        const fresh = randomUUID();
        ids.set(choice.id, fresh);
        return { ...choice, id: fresh };
      });
      const copy: Property = {
        id: randomUUID(),
        databaseId: property.databaseId,
        name: freeName(order, property.name),
        type: property.type,
        // A copy of a two-way relation links one way: the other side
        // already shows the first.
        options: oneWay(
          choices ? { ...property.options, choices } : property.options,
        ),
      };
      const values = valuesFor(tx, property);
      tx.insert(properties)
        .values({ ...copy, ...values.owner, position: 0, createdAt: now() })
        .run();
      const map = (value: RowValue['value']) =>
        Array.isArray(value)
          ? value.map((v) => ids.get(v) ?? v)
          : typeof value === 'string'
            ? (ids.get(value) ?? value)
            : value;
      values.insert(
        tx,
        copy.id,
        values.all(tx, id).map(({ rowId, value }) => ({
          rowId,
          value: choices ? map(value) : value,
        })),
      );
      const placed = order.map((p) => p.id);
      placed.splice(placed.indexOf(id) + 1, 0, copy.id);
      writeOrder(tx, placed);
      return copy;
    });
    this.#tell(copy.databaseId, origin);
    return copy;
  }

  /** Moves property `id` to place `to` among its database's properties. */
  move(id: string, to: number, origin?: unknown): Property[] {
    const { order, moved } = this.#db.transaction((tx) => {
      const property = requireProperty(tx, id);
      const order = propertiesOf(tx, property.databaseId);
      const from = order.findIndex((p) => p.id === id);
      const place = Math.min(to, order.length - 1);
      if (from === place) return { order, moved: false };
      const [taken] = order.splice(from, 1);
      if (taken) order.splice(place, 0, taken);
      writeOrder(
        tx,
        order.map((p) => p.id),
      );
      return { order, moved: true };
    });
    const databaseId = order[0]?.databaseId;
    if (moved && databaseId) this.#tell(databaseId, origin);
    return order;
  }

  /** Deletes property `id` and its values; answers with them for Undo. */
  delete(id: string, origin?: unknown): PropertySnapshot {
    const { snapshot, partner } = this.#db.transaction((tx) => {
      const property = requireProperty(tx, id);
      const snapshot = snapshotOf(tx, property);
      requireUndoable(snapshot.values, property.name, {
        method: 'databases.restoreProperty',
        params: { snapshot },
      });
      // The other side of a two-way relation stays, linking one way.
      const partner = unpair(tx, property);
      tx.delete(properties).where(eq(properties.id, id)).run();
      writeOrder(
        tx,
        propertiesOf(tx, property.databaseId).map((p) => p.id),
      );
      return { snapshot, partner };
    });
    this.#tell(snapshot.property.databaseId, origin);
    if (partner && partner !== snapshot.property.databaseId) {
      this.#tell(partner, origin);
    }
    return snapshot;
  }

  /**
   * Puts `snapshot` back: its name, type, options, place and every value
   * whose row is still in its database. A property still there (a retype
   * undone) takes the snapshot's shape and values in place of its own.
   */
  restore(snapshot: PropertySnapshot, origin?: unknown): Property {
    return this.#restore(snapshot, undefined, origin).property;
  }

  /**
   * Undoes a retype: puts `snapshot` back, but only on rows whose value is
   * still what the retype `left`. A row someone wrote to since keeps its
   * value (as a value of the old type) and is counted in `skipped`.
   */
  undoRetype(
    snapshot: PropertySnapshot,
    left: readonly RowValue[],
    origin?: unknown,
  ): UndoneRetype {
    return this.#restore(snapshot, left, origin);
  }

  #restore(
    snapshot: PropertySnapshot,
    left: readonly RowValue[] | undefined,
    origin?: unknown,
  ): UndoneRetype {
    const problem = snapshotProblem(snapshot);
    if (problem) throw new PageError(problem);
    let skipped = 0;
    const { restored, partner } = this.#db.transaction((tx) => {
      skipped = 0;
      const property = { ...snapshot.property };
      const set = property.options.rollup;
      if (set) {
        // What a rollup comes to is worked out when read, never kept.
        property.options = { ...property.options, rollup: rollupSetUp(set) };
      }
      property.options = formulaSetUp(property.options);
      // A two-way relation pairs up again if its other side is still free.
      const partner = repair(tx, property);
      if (!partner) property.options = oneWay(property.options);
      const values = valuesFor(tx, property);
      const order = propertiesOf(tx, property.databaseId);
      const here = order.find((p) => p.id === property.id);
      const others = order.filter((p) => p.id !== property.id);
      const back: Property = {
        ...property,
        name: freeName(others, property.name),
      };
      // Rows written to since a retype keep what they hold.
      let kept: RowValue[] = [];
      let written = new Set<string>();
      if (here && left) {
        const was = new Map(left.map((v) => [v.rowId, v.value]));
        const now = values.all(tx, back.id);
        const changed = now.filter(
          (v) => !sameValue(v.value, was.get(v.rowId)),
        );
        const cleared = left.filter(
          (v) => !now.some((n) => n.rowId === v.rowId),
        );
        written = new Set([...changed, ...cleared].map((v) => v.rowId));
        skipped = written.size;
        kept = carryBack(here, back, changed);
      }
      if (here) {
        tx.update(properties)
          .set({
            name: back.name,
            type: back.type,
            options: back.options,
            fill: null,
          })
          .where(eq(properties.id, back.id))
          .run();
        values.clear(tx, back.id);
      } else {
        if (order.length >= MAX_DATABASE_PROPERTIES) {
          throw new PageError(DATABASE_FULL_TEXT);
        }
        requireFree(tx, back.id);
        tx.insert(properties)
          .values({ ...back, ...values.owner, position: 0, createdAt: now() })
          .run();
        const ids = others.map((p) => p.id);
        ids.splice(Math.min(snapshot.position, ids.length), 0, back.id);
        writeOrder(tx, ids);
      }
      const old = restorable(tx, values, { ...snapshot, property: back });
      values.insert(tx, back.id, [
        ...old.filter((v) => !written.has(v.rowId)),
        ...kept,
      ]);
      if (back.type === 'id') giveIds(tx, back.databaseId);
      // Both sides of a pair show the same links again.
      if (partner) reconcile(tx, back);
      return { restored: back, partner };
    });
    this.#tell(restored.databaseId, origin);
    if (partner && partner !== restored.databaseId) this.#tell(partner, origin);
    return { property: restored, skipped };
  }
}

/**
 * Refuses a type change from the times and authors Ariadne reads itself,
 * and to or from a relation or person, whose ids nothing else holds.
 */
function requireRetypable(property: Property, target: PropertyType): void {
  if (isLinkType(property.type) || !canRetypeTo(target)) {
    const what = isLinkType(property.type) ? property.type : target;
    throw new PageError(
      `A ${what} keeps its type and nothing becomes one. Add a new property instead.`,
    );
  }
  if (!canRetypeFrom(property.type)) {
    throw new PageError(
      `${property.name} is set by Ariadne, so its type stays. Add a new property instead.`,
    );
  }
}

/** Refuses a snapshot whose id another owner's property took meanwhile. */
function requireFree(tx: Tx, id: string): void {
  const taken = tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, id))
    .get();
  if (taken) throw new PageError('That property is in use elsewhere.');
}

/**
 * `property` with a new type or number format, its values converted and
 * stored. Answers with the snapshot from before (its old name included)
 * when values changed.
 */
function retype(
  tx: Tx,
  property: Property,
  { type, options }: Pick<PropertyChange, 'type' | 'options'>,
): ChangedProperty {
  const target = type ?? property.type;
  if (options && target !== 'number' && target !== 'formula') {
    throw new PageError(`Only a number has a format.`);
  }
  if (target === property.type) {
    // A number's options are its format alone: plain is none at all. A
    // formula that comes to a number keeps its words beside its format.
    const { formula } = property.options;
    const kept = formula ? { formula: { expression: formula.expression } } : {};
    const next = options
      ? { ...property, options: { ...kept, ...options } }
      : property;
    return { property: next, before: null, lost: 0, left: [] };
  }
  requireRetypable(property, target);
  const values = valuesFor(tx, property);
  const before = snapshotOf(tx, property);
  const converted = convertProperty(
    property,
    { type: target, options },
    before.values,
    randomUUID,
  );
  // Undo sends the snapshot and the values the retype left back together.
  requireUndoable(before.values, property.name, {
    method: 'databases.undoRetype',
    params: { snapshot: before, left: converted.values },
  });
  values.clear(tx, property.id);
  values.insert(tx, property.id, converted.values);
  return {
    property: { ...property, type: target, options: converted.options },
    before,
    lost: converted.lost,
    left: converted.values,
  };
}
