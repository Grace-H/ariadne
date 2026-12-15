// @vitest-environment happy-dom
import { createPageEditor, type Editor } from '@ariadne/editor';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createDateTools } from './date-mentions.ts';

let editor: Editor;
let doc: Y.Doc;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 10, 14));
  doc = new Y.Doc();
  const element = document.createElement('div');
  document.body.append(element);
  editor = createPageEditor({
    element,
    doc,
    dates: createDateTools(() => editor),
  });
});
afterEach(() => {
  editor.destroy();
  doc.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});
function press(key: string, target: Element = editor.view.dom) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );
}
const chip = () => document.querySelector<HTMLElement>('.date-mention')!;
const field = () => document.querySelector<HTMLInputElement>('.time-field')!;

it.each([
  ['today', '2026-12-10'],
  ['tomorrow', '2026-12-11'],
  ['Friday', '2026-12-11'],
  ['12 Jan', '2027-01-12'],
  ['29 Feb', '2028-02-29'],
])('offers @%s and keeps the chosen day', (word, day) => {
  editor.commands.insertContent('Meet @' + word);
  expect(document.querySelector('[role=option]')?.textContent).toContain(day);
  press('Enter');
  expect(chip().textContent).toBe(day);
  vi.setSystemTime(new Date(2027, 1, 1));
  expect(editor.getText()).toContain('Meet ' + day);
  expect(doc.getXmlFragment('content').toString()).toContain(day);
});
it('leaves addresses, invalid days and dismissed suggestions alone', () => {
  editor.commands.insertContent('me@friday');
  expect(document.querySelector('[role=option]')).toBeNull();
  editor.commands.insertContent(' @31 Feb');
  expect(document.querySelector('[role=option]')).toBeNull();
  editor.commands.insertContent(' @today');
  press('Escape');
  expect(document.querySelector('[role=option]')).toBeNull();
  expect(editor.getText()).toContain('me@friday @31 Feb @today');
});
it('shows no empty menu for an @name that is not a date and keeps Enter free', () => {
  editor.commands.insertContent('Ask @thomas');
  expect(document.querySelector('[role=option]')).toBeNull();
  expect(document.querySelector('[role=listbox]:not([hidden])')).toBeNull();
  // Enter still splits the paragraph: no menu holds the key.
  press('Enter');
  expect(editor.state.doc.childCount).toBe(2);
});
it('names the chip for screen readers', () => {
  editor.commands.insertContent('@today');
  press('Enter');
  expect(chip().getAttribute('aria-label')).toBe(
    '2026-12-10. Edit date or reminder',
  );
});
it('sets a reminder by keyboard, refuses the past and removes it by click', () => {
  editor.commands.insertContent('@today');
  press('Tab');
  editor.commands.setNodeSelection(1);
  press('Enter');
  field().value = '13:00';
  press('Enter', field());
  expect(field().validationMessage).toContain('future');
  field().value = '16:30';
  press('Enter', field());
  expect(chip().textContent).toContain('16:30');
  const html = editor.getHTML();
  editor.commands.setContent(html);
  expect(chip().textContent).toContain('16:30');
  chip().click();
  document.querySelector<HTMLButtonElement>('.dialog-actions button')!.click();
  expect(chip().textContent).toBe('2026-12-10');
});
