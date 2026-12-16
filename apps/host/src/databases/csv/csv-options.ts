import { chosen, type Property, type PropertyValue } from '@ariadne/contracts';

// Ordinary lists stay readable in spreadsheets. When a name needs escaping,
// a JSON string or string array inside the CSV field also distinguishes one
// select from a multi-select with just one selected option.
const needsEscaping = (name: string) => /[",]/.test(name);

export function optionText(property: Property, value: PropertyValue): string {
  const names = chosen(property.options, value).map((choice) => choice.name);
  if (!names.some(needsEscaping)) return names.join(', ');
  return JSON.stringify(property.type === 'select' ? names[0] : names);
}

/** Only recognise escaped option cells we could have written ourselves. */
export function escapedOptions(cell: string): string | string[] | undefined {
  if (!cell.startsWith('"') && !cell.startsWith('["')) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(cell);
  } catch {
    // A literal quote or bracket in an ordinary option name.
    return undefined;
  }
  if (typeof value === 'string' && needsEscaping(value)) return value;
  if (
    Array.isArray(value) &&
    value.every((name) => typeof name === 'string') &&
    value.some(needsEscaping)
  )
    return value;
  return undefined;
}
