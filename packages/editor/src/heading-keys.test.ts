// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createPageEditor, type Editor } from './index.ts';
import { blockDigitFor } from './heading-keys.ts';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

function setup(html: string): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = createPageEditor({ element, doc: new Y.Doc() });
  editor.commands.setContent(html);
  editor.commands.focus('start');
  editors.push(editor);
  return editor;
}

interface Press {
  key: string;
  code: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  altGraph?: boolean;
}

/** Presses a key in the editor; true when the editor took it (default prevented). */
function press(editor: Editor, { altGraph = false, ...init }: Press): boolean {
  const event = new KeyboardEvent('keydown', {
    ...init,
    bubbles: true,
    cancelable: true,
  });
  event.getModifierState = (name) => name === 'AltGraph' && altGraph;
  editor.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
}

// Belgian AZERTY on Windows: the digit row types `&é"'(§è!ç` unshifted, and
// AltGr (Ctrl+Alt) types `|@#` and `{}` on the row's 1, 2, 3, 9 and 0.
const AZERTY_ROW = ['à', '&', 'é', '"', "'", '(', '§'];
const ALTGR_CHARS = ['}', '|', '@', '#', '^', '[', '^'];

describe('heading keys on an AZERTY keyboard', () => {
  it('Ctrl+Alt+1 to 6 make headings, by the key the digit sits on', () => {
    for (let level = 1; level <= 6; level += 1) {
      const editor = setup('<p>Plan</p>');
      // Left Ctrl and Alt together: the browser names the typed character.
      press(editor, {
        key: AZERTY_ROW[level]!,
        code: `Digit${level}`,
        ctrlKey: true,
        altKey: true,
      });
      expect(editor.getHTML()).toContain(`<h${level}`);
    }
  });

  it('Ctrl+Alt+0 makes normal text, and the key again takes a heading back', () => {
    const editor = setup('<h2>Plan</h2>');
    press(editor, { key: 'à', code: 'Digit0', ctrlKey: true, altKey: true });
    expect(editor.getHTML()).toContain('<p');
    expect(editor.getHTML()).not.toContain('<h2');
    press(editor, { key: '&', code: 'Digit1', ctrlKey: true, altKey: true });
    press(editor, { key: '&', code: 'Digit1', ctrlKey: true, altKey: true });
    expect(editor.getHTML()).not.toContain('<h1');
  });

  it('leaves Ctrl+Shift+0 to 6 alone: there is no second heading key', () => {
    for (let digit = 0; digit <= 6; digit += 1) {
      const editor = setup('<p>Plan</p>');
      const taken = press(editor, {
        key: String(digit),
        code: `Digit${digit}`,
        ctrlKey: true,
        shiftKey: true,
      });
      expect(taken).toBe(false);
      expect(editor.getHTML()).not.toContain('<h');
    }
  });

  it('keeps Ctrl+Shift+7 to 9 for the lists', () => {
    const editor = setup('<p>Plan</p>');
    press(editor, { key: '8', code: 'Digit8', ctrlKey: true, shiftKey: true });
    expect(editor.getHTML()).toContain('<ul');
  });

  it('leaves AltGr characters (| @ # { }) to type', () => {
    for (let digit = 0; digit <= 6; digit += 1) {
      const editor = setup('<p>Plan</p>');
      const taken = press(editor, {
        key: ALTGR_CHARS[digit]!,
        code: `Digit${digit}`,
        ctrlKey: true,
        altKey: true,
        altGraph: true,
      });
      expect(taken).toBe(false);
      expect(editor.getHTML()).not.toContain('<h');
    }
  });

  it('ignores the other keys', () => {
    const editor = setup('<p>Plan</p>');
    for (const init of [
      { key: '1', code: 'Digit1', ctrlKey: true },
      { key: '1', code: 'Digit1', altKey: true },
      { key: '7', code: 'Digit7', ctrlKey: true, altKey: true },
      { key: 'a', code: 'KeyA', ctrlKey: true, altKey: true },
    ]) {
      expect(press(editor, init)).toBe(false);
    }
    expect(editor.getHTML()).not.toContain('<h');
  });

  it('still turns a line into a heading on a QWERTY keyboard', () => {
    const editor = setup('<p>Plan</p>');
    press(editor, { key: '2', code: 'Digit2', ctrlKey: true, altKey: true });
    expect(editor.getHTML()).toContain('<h2');
  });
});

describe('heading keys, other cases', () => {
  it('leave a page that cannot be edited alone', () => {
    const editor = setup('<p>Plan</p>');
    editor.setEditable(false);
    const taken = press(editor, {
      key: '&',
      code: 'Digit1',
      ctrlKey: true,
      altKey: true,
    });
    expect(taken).toBe(false);
    expect(editor.getHTML()).not.toContain('<h1');
  });
});

describe('blockDigitFor', () => {
  const event = (init: Partial<Press> & { code: string }) => ({
    code: init.code,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: false,
    altKey: init.altKey ?? false,
    shiftKey: init.shiftKey ?? false,
    getModifierState: (name: string) => name === 'AltGraph' && !!init.altGraph,
  });

  it('reads the digit from the physical key', () => {
    expect(
      blockDigitFor(event({ code: 'Digit4', ctrlKey: true, altKey: true })),
    ).toBe(4);
    expect(
      blockDigitFor(event({ code: 'Digit7', ctrlKey: true, altKey: true })),
    ).toBeUndefined();
  });

  it('refuses AltGr, Meta, both Alt and Shift, and other digits', () => {
    const base = { code: 'Digit2', ctrlKey: true };
    expect(
      blockDigitFor(event({ ...base, altKey: true, altGraph: true })),
    ).toBeUndefined();
    expect(
      blockDigitFor({ ...event({ ...base, altKey: true }), metaKey: true }),
    ).toBeUndefined();
    expect(
      blockDigitFor(event({ ...base, altKey: true, shiftKey: true })),
    ).toBeUndefined();
    expect(blockDigitFor(event({ ...base, shiftKey: true }))).toBeUndefined();
    expect(blockDigitFor(event(base))).toBeUndefined();
    expect(
      blockDigitFor(event({ code: 'Digit0', ctrlKey: true, altKey: true })),
    ).toBe(0);
  });
});
