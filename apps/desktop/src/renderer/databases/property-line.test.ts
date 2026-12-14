// @vitest-environment happy-dom
import type { Property, PropertyValue } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { editInPlace } from './property-line.ts';

const property = (type: Property['type']): Property => ({
  id: '10000000-0000-4000-8000-000000000001',
  databaseId: '00000000-0000-4000-8000-000000000001',
  name: 'Field',
  type,
  options: {},
});

/** Opens an edit on `text`; `saves` collects what it writes. */
function open(type: Property['type'], text: string, stored: PropertyValue) {
  const cell = document.createElement('button');
  document.body.append(cell);
  const saves: (PropertyValue | null)[] = [];
  const edit = editInPlace({
    cell,
    property: property(type),
    text,
    stored: () => stored,
    save: (value) => saves.push(value),
    dropped: () => undefined,
    closed: () => undefined,
  });
  const field = document.querySelector('input') as HTMLInputElement;
  return { field, edit, saves };
}

describe('editInPlace (#1381)', () => {
  it.each(['1.234', '0.125', '-1.234', '1234.5', '40'])(
    'writes nothing when the number %s is left as it was',
    (text) => {
      const { field, saves } = open('number', text, Number(text));
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      expect(saves).toEqual([]);
    },
  );

  it('writes nothing on blur, even after another window changed the value', () => {
    const { field, saves } = open('number', '40', 45);
    field.dispatchEvent(new Event('blur'));
    expect(saves).toEqual([]);
  });

  it('keeps a multiline text value when its field is left untouched', () => {
    const { field, saves } = open('text', 'one\ntwo', 'one\ntwo');
    field.dispatchEvent(new Event('blur'));
    expect(saves).toEqual([]);
  });

  it('still writes what was typed', () => {
    const { field, saves } = open('number', '40', 40);
    field.value = '45';
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(saves).toEqual([45]);
  });
});
