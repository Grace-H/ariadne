import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

/** The block a digit key turns a line into: 0 is Normal text, 1 to 6 headings. */
type BlockDigit = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** The key press as far as the heading keys read it. */
type HeadingKeyEvent = Pick<
  KeyboardEvent,
  'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'getModifierState'
>;

/**
 * The block a key press asks for on Windows and Linux, read from the
 * physical digit key, not the character it types. Layouts like Belgian and
 * French AZERTY type `&` or `é` for the digit row, so the editor's own
 * `Mod-Alt-1` (matched by character, and never by place while Ctrl and Alt
 * are both down on Windows) never fired there. Two presses count:
 * Ctrl+Alt+digit, unless AltGr is down (it types `@`, `#`, `|`, `{`, `}`
 * and must keep typing), and Ctrl+Shift+digit, which no layout types with
 * and so always works. Undefined for any other press.
 */
export function blockDigitFor(event: HeadingKeyEvent): BlockDigit | undefined {
  const digit = /^Digit([0-6])$/.exec(event.code)?.[1];
  if (digit === undefined || !event.ctrlKey || event.metaKey) return undefined;
  if (event.altKey === event.shiftKey) return undefined;
  if (event.altKey && event.getModifierState('AltGraph')) return undefined;
  return Number(digit) as BlockDigit;
}

function isMac(): boolean {
  return typeof navigator !== 'undefined' && navigator.platform.includes('Mac');
}

/**
 * Heading keys for keyboards whose digit row needs Shift. A Mac keeps the
 * editor's own ⌘⌥ keys, which Option does not break.
 */
export const HeadingKeys = Extension.create({
  name: 'headingKeys',
  priority: 1000,

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        props: {
          handleKeyDown: (_view, event) => {
            if (isMac() || event.isComposing || !editor.isEditable)
              return false;
            const digit = blockDigitFor(event);
            if (digit === undefined) return false;
            const done =
              digit === 0
                ? editor.commands.setParagraph()
                : editor.commands.toggleHeading({ level: digit });
            if (done) event.preventDefault();
            return done;
          },
        },
      }),
    ];
  },
});
