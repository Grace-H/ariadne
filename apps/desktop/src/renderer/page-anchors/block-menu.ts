import type { AnchorKind } from '@ariadne/contracts';
import {
  anchorBlockAtCursor,
  linkTargetOf,
  type BlockLinkTarget,
  type Editor,
  type PageEditorOptions,
} from '@ariadne/editor';
import { createMenu, placeMenu } from '../menu-button.ts';
import { $, type Shell } from '../shell.ts';

/** The key that copies a link to the block the cursor is in. */
const COPY_BLOCK_LINK_KEY = 'Ctrl+Alt+K';

/**
 * The right-click menu of a block's grip, at the pointer: Copy link to the
 * heading or block. `copy` gets the link target once its id is made.
 */
export function createBlockMenu(
  copy: (target: BlockLinkTarget) => void,
): NonNullable<PageEditorOptions['blockMenu']> {
  const element = $('#block-menu');
  /** The block whose menu is open; the menu closes before it chooses. */
  interface Choice {
    label: string;
    shortcut: string;
    editor: Editor;
    block: { pos: number; kind: AnchorKind; text: string };
  }
  let shown: Omit<Choice, 'label' | 'shortcut'> | undefined;
  const menu = createMenu<Choice>({
    menu: element,
    choices: () =>
      shown
        ? [
            {
              ...shown,
              label: `Copy link to ${shown.block.kind === 'heading' ? 'heading' : 'block'}`,
              shortcut: COPY_BLOCK_LINK_KEY,
            },
          ]
        : [],
    choose: ({ editor, block }) => {
      if (editor.isDestroyed) return;
      const target = linkTargetOf(editor, block);
      if (target) copy(target);
    },
    opener: () => undefined,
    closed: () => {
      const editor = shown?.editor;
      shown = undefined;
      if (editor && !editor.isDestroyed) editor.view.focus();
    },
  });
  return (editor, block, at) => {
    menu.close(false);
    shown = { editor, block };
    menu.open();
    placeMenu(
      element,
      document.body,
      new MouseEvent('contextmenu', { clientX: at.x, clientY: at.y }),
    );
  };
}

/** **Copy link to this heading or block** in Ctrl+K, for the cursor's block. */
export function addCopyBlockLinkCommand(
  shell: Shell,
  copy: (target: BlockLinkTarget) => void,
): void {
  shell.commands.add({
    id: 'page.copyBlockLink',
    title: 'Copy link to this heading or block',
    keywords: ['link', 'heading', 'paragraph', 'anchor', 'reference'],
    enabled: () => !!shell.current && !shell.current.editor.isDestroyed,
    run: () => {
      const editor = shell.current?.editor;
      const block = editor && anchorBlockAtCursor(editor);
      const target = editor && block && linkTargetOf(editor, block);
      if (target) copy(target);
      else shell.showNotice('Put the cursor in a heading or a line of text.');
    },
  });
}
