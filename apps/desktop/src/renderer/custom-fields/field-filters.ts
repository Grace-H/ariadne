import {
  type CustomField,
  type CustomFieldType,
  type CustomFieldValue,
  type Task,
} from '@ariadne/contracts';

// How custom fields filter and order tasks. Pure, so the list, board, table
// and filter bar agree.

export const FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Text',
  number: 'Number',
  choice: 'Choice',
  date: 'Date',
};

/** The fields of the project shown, or of every project when none is. */
export function fieldsInScope(
  fields: readonly CustomField[],
  project: string | undefined,
): CustomField[] {
  return project === undefined
    ? [...fields]
    : fields.filter((field) => field.projectId === project);
}

/**
 * Task `task`'s value for `field` as the task views read it (#1162): text,
 * a number, a choice's id, or a date's first day. Stored values take a
 * database row's shapes; one the field can't show reads as none.
 */
export function fieldValueOf(
  task: Pick<Task, 'fieldValues'>,
  field: Pick<CustomField, 'id' | 'type'>,
): CustomFieldValue | undefined {
  const value = task.fieldValues[field.id];
  if (field.type === 'date') {
    return typeof value === 'object' && !Array.isArray(value)
      ? value.start.slice(0, 10)
      : undefined;
  }
  return typeof value === 'string' || typeof value === 'number'
    ? value
    : undefined;
}

/** A sort or column that orders by a custom field: `field:<id>`. */
export type FieldKey = `field:${string}`;

export const fieldKey = (id: string): FieldKey => `field:${id}`;

/** The field id in `key`, if it names one. */
export function fieldIdOf(key: string): string | undefined {
  return key.startsWith('field:') ? key.slice(6) : undefined;
}

/** The name of the field `key` names, as a sort or column shows it. */
export const fieldName = (key: FieldKey, fields: readonly CustomField[]) =>
  fields.find((f) => f.id === fieldIdOf(key))?.name ?? 'Field';

/** True for a stored `field:<id>` that could name a field. */
export const isFieldKey = (value: unknown): value is FieldKey =>
  typeof value === 'string' &&
  value.length <= 48 &&
  /^field:[0-9a-f-]{36}$/i.test(value);

/** True for a stored field filter that could be one. */
export const isFieldFilter = (value: unknown): value is string =>
  typeof value === 'string' &&
  (value === 'any' || /^[0-9a-f-]{36}:(set|empty|[0-9a-f-]{36})$/i.test(value));
