// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { typicalMs } from '../../../../../test-fixtures/timing.ts';
import { createPicker } from './picker.ts';

it('opens a menu of 1,500 faces in good time', () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({
    value: `f${i}`,
    text: `Font ${i}`,
    fontFamily: `"Font ${i}"`,
  }));
  const picker = createPicker({
    className: 'field',
    choices: many,
    value: 'a',
    label: 'Font',
    filterLabel: 'Filter fonts',
  });
  document.body.append(picker);
  picker.focus();
  const ms = typicalMs(() => {
    picker.click();
    picker.close();
  });
  // happy-dom builds the nodes but has no layout, so this guards the DOM work.
  expect(ms).toBeLessThan(1000);
});
