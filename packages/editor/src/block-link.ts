import { type AnchorKind } from '@ariadne/contracts';
import { Extension, type Editor } from '@tiptap/core';
import { type BlockHandleOptions } from './block-handle.ts';
import {
  anchorBlockAround,
  anchorBlockAtCursor,
  ensureAnchorAt,
  type AnchorBlock,
} from './block-anchor.ts';

/** A heading or block that a link was asked for, with its id made. */
export interface BlockLinkTarget {
  anchor: string;
  kind: AnchorKind;
  text: string;
}

/** What "Copy link" on a heading or block does, and the menu on its grip. */
export interface BlockLinkOptions {
  /** Copies a link to the target (the app writes `ariadne:page/<id>#<anchor>`). */
  copy?: ((target: BlockLinkTarget) => void) | undefined;
  /** Opens the menu of the block at `pos`, at a point on screen. */
  menu?:
    | ((
        editor: Editor,
        block: { pos: number; kind: AnchorKind; text: string },
        at: { x: number; y: number },
      ) => void)
    | undefined;
}

/** Makes the id of `block` and says what a link to it needs. */
export function linkTargetOf(
  editor: Editor,
  block: Pick<AnchorBlock, 'pos' | 'kind' | 'text'>,
): BlockLinkTarget | undefined {
  const anchor = ensureAnchorAt(editor, block.pos);
  return anchor ? { anchor, kind: block.kind, text: block.text } : undefined;
}

/**
 * Copy link to the heading or paragraph the cursor is in: Ctrl+Alt+K. The
 * grip's menu offers the same for the block beside it.
 */
export const BlockLink = Extension.create<BlockLinkOptions>({
  name: 'blockLink',

  addOptions() {
    return { copy: undefined, menu: undefined };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Alt-k': ({ editor }) => {
        const copy = this.options.copy;
        const block = anchorBlockAtCursor(editor);
        if (!copy) return false;
        // Nothing to link in an empty line: say so by doing nothing, not by typing.
        if (!block) return true;
        const target = linkTargetOf(editor, block);
        if (target) copy(target);
        return true;
      },
    };
  },
});

/** How far in from a block's left edge a click on its grip looks for text. */
const GRIP_TEXT_INSET = 24;

/**
 * What right-clicking a block's grip does: the menu of the heading or
 * paragraph at the pointer's height, if there is one.
 */
export function gripMenu(
  menu: BlockLinkOptions['menu'],
  editor: () => Editor,
): BlockHandleOptions['onMenu'] {
  if (!menu) return undefined;
  return (view, shown, at) => {
    const found = view.posAtCoords({
      left: shown.dom.getBoundingClientRect().left + GRIP_TEXT_INSET,
      top: at.y,
    });
    const block = anchorBlockAround(
      view.state.doc,
      found?.pos ?? shown.pos + 1,
    );
    if (block) menu(editor(), block, at);
  };
}
