import {
  canInsertMath,
  insertMath,
  SLASH_COMMANDS,
  type Editor,
} from '@ariadne/editor';
import type { CommandRegistry } from './commands/registry.ts';

/** Palette wording, kept apart from the slash menu's titles so renaming one does not rename the other. */
const TITLES = {
  math: 'Insert block equation',
  inlineMath: 'Insert inline equation',
  diagram: 'Insert diagram',
} as const;

/**
 * Ctrl+K borrows focus to search, then restores it before running a command.
 * Only the editors handed in are covered (the open page and the task
 * description); other editor surfaces get no commands yet.
 */
export function addEquationCommands(
  commands: CommandRegistry,
  origin: () => HTMLElement | null,
  editors: () => readonly (Editor | undefined)[],
): void {
  const target = () => {
    const focus = origin() ?? document.activeElement;
    return editors().find(
      (editor) => editor && !editor.isDestroyed && editor.view.dom === focus,
    );
  };
  for (const { id, keywords } of SLASH_COMMANDS) {
    if (id !== 'math' && id !== 'inlineMath' && id !== 'diagram') continue;
    commands.add({
      id: 'editor.' + id,
      title: TITLES[id],
      keywords,
      enabled() {
        const editor = target();
        return editor !== undefined && canInsertMath(editor, id);
      },
      run() {
        const editor = target();
        if (editor) insertMath(editor, id);
      },
    });
  }
}
