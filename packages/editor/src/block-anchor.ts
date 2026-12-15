import {
  ANCHOR_ATTRIBUTE,
  AnchorId,
  anchorText,
  newAnchorId,
  type AnchorChoice,
  type AnchorKind,
} from '@ariadne/contracts';
import { Extension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/*
 * Headings and paragraphs a link can point at. A block gets an id (the
 * `blockId` attribute) the first time someone links to it. The id is part of
 * the block, so it follows the block when its text changes or it moves, and
 * it is not kept when the block is copied or pasted (a copy is a new block).
 */

/** The nodes that can hold an id. */
const ANCHOR_NODES = ['paragraph', 'heading'] as const;

/** How long a block stays marked after a link opened it. */
const HIGHLIGHT_MS = 2_000;

const highlightKey = new PluginKey<DecorationSet>('anchorHighlight');

/** Gives headings and paragraphs the `blockId` attribute, and marks one a link opened. */
export const BlockAnchor = Extension.create({
  name: 'blockAnchor',

  addGlobalAttributes() {
    return [
      {
        types: [...ANCHOR_NODES],
        attributes: {
          [ANCHOR_ATTRIBUTE]: {
            default: null,
            // A new line made by Enter is a new block, not the same anchor.
            keepOnSplit: false,
            // Never read from pasted HTML: a copy is a different block.
            parseHTML: () => null,
            renderHTML: (attributes: Record<string, unknown>) => {
              const id = attributes[ANCHOR_ATTRIBUTE];
              return typeof id === 'string' ? { 'data-block-id': id } : {};
            },
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: highlightKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const shown = tr.getMeta(highlightKey) as
              { from: number; to: number } | 'clear' | undefined;
            if (shown === 'clear') return DecorationSet.empty;
            if (shown) {
              return DecorationSet.create(tr.doc, [
                Decoration.node(shown.from, shown.to, {
                  class: 'anchor-highlight',
                }),
              ]);
            }
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => highlightKey.getState(state),
        },
      }),
      new Plugin({
        key: new PluginKey('blockAnchorSplit'),
        appendTransaction: (trs, oldState, state) =>
          moveIdAfterSplit(trs, oldState, state),
      }),
    ];
  },
});

/**
 * Enter at the start of a linked line leaves the id on the new empty line
 * above; the id goes back to the line that holds the words.
 */
function moveIdAfterSplit(
  trs: readonly Transaction[],
  oldState: EditorState,
  state: EditorState,
): Transaction | null {
  if (!trs.some((tr) => tr.docChanged)) return null;
  const { $from } = state.selection;
  if (!state.selection.empty || $from.parentOffset !== 0) return null;
  const here = $from.parent;
  const index = $from.index($from.depth - 1);
  if (index === 0 || !here.content.size) return null;
  const before = $from.node($from.depth - 1).child(index - 1);
  const id: unknown = before.attrs.blockId;
  if (typeof id !== 'string' || before.content.size) return null;
  if (here.attrs.blockId && here.attrs.blockId !== id) return null;
  const beforePos = $from.before() - before.nodeSize;
  const old = oldState.doc.nodeAt(beforePos);
  if (old?.attrs.blockId !== id || !old.content.size) return null;
  return state.tr
    .setNodeAttribute(beforePos, ANCHOR_ATTRIBUTE, null)
    .setNodeAttribute($from.before(), ANCHOR_ATTRIBUTE, id)
    .setMeta('addToHistory', false);
}

/** A heading or paragraph with words, and what a link to it shows. */
export interface AnchorBlock {
  pos: number;
  node: PMNode;
  kind: AnchorKind;
  text: string;
  /** Its id, if links point at it already. */
  anchor: string | undefined;
}

/** A block's words, a chip as its title. */
function wordsOf(node: PMNode): string {
  return anchorText(
    node.textBetween(0, node.content.size, ' ', (leaf) =>
      typeof leaf.attrs.title === 'string' ? leaf.attrs.title : ' ',
    ),
  );
}

function idOf(node: PMNode): string | undefined {
  const id: unknown = node.attrs[ANCHOR_ATTRIBUTE];
  return typeof id === 'string' && AnchorId.safeParse(id).success
    ? id
    : undefined;
}

/** Every heading and paragraph with words, in page order. */
export function anchorBlocks(doc: PMNode): AnchorBlock[] {
  const blocks: AnchorBlock[] = [];
  doc.descendants((node, pos) => {
    const name = node.type.name;
    if (name !== 'heading' && name !== 'paragraph') {
      return !node.isTextblock;
    }
    const text = wordsOf(node);
    if (text) {
      blocks.push({
        pos,
        node,
        kind: name === 'heading' ? 'heading' : 'block',
        text,
        anchor: idOf(node),
      });
    }
    return false;
  });
  return blocks;
}

/** The heading or paragraph with id `anchor`, if the page still has it. */
export function findAnchor(
  doc: PMNode,
  anchor: string,
): { pos: number; node: PMNode } | undefined {
  let found: { pos: number; node: PMNode } | undefined;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.isTextblock) {
      if (node.attrs[ANCHOR_ATTRIBUTE] === anchor) found = { pos, node };
      return false;
    }
    return true;
  });
  return found;
}

/** Headings (or paragraphs) whose words hold `query`, as the host lists them. */
export function anchorChoices(
  doc: PMNode,
  kind: AnchorKind,
  query: string,
  limit: number,
): (AnchorChoice & { pos: number })[] {
  const wanted = query.trim().toLocaleLowerCase();
  const out: (AnchorChoice & { pos: number })[] = [];
  let index = 0;
  for (const block of anchorBlocks(doc)) {
    if (block.kind !== kind) continue;
    const at = index++;
    if (wanted && !block.text.toLocaleLowerCase().includes(wanted)) continue;
    const level = Number(block.node.attrs.level);
    out.push({
      index: at,
      kind,
      ...(kind === 'heading' && level >= 1 && level <= 6 ? { level } : {}),
      text: block.text,
      ...(block.anchor ? { anchor: block.anchor } : {}),
      pos: block.pos,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The id of the block at `pos`, made first if it has none. The id is not an
 * undo step of its own: undoing the typing before it keeps the links working.
 */
export function ensureAnchorAt(
  editor: Editor,
  pos: number,
): string | undefined {
  const node = editor.state.doc.nodeAt(pos);
  if (!node?.isTextblock) return undefined;
  const existing = idOf(node);
  if (existing) return existing;
  const taken = new Set(anchorBlocks(editor.state.doc).map((b) => b.anchor));
  let id = newAnchorId();
  while (taken.has(id)) id = newAnchorId();
  const { tr } = editor.state;
  tr.setNodeAttribute(pos, ANCHOR_ATTRIBUTE, id).setMeta('addToHistory', false);
  editor.view.dispatch(tr);
  return id;
}

/** `node` (at `pos`) as an anchor block, if it is a heading or paragraph with words. */
function anchorBlockOf(node: PMNode, pos: number): AnchorBlock | undefined {
  const name = node.type.name;
  if (name !== 'heading' && name !== 'paragraph') return undefined;
  const text = wordsOf(node);
  if (!text) return undefined;
  return {
    pos,
    node,
    kind: name === 'heading' ? 'heading' : 'block',
    text,
    anchor: idOf(node),
  };
}

/** The heading or paragraph that holds document position `pos`, if any. */
export function anchorBlockAround(
  doc: PMNode,
  pos: number,
): AnchorBlock | undefined {
  if (pos < 0 || pos > doc.content.size) return undefined;
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.isTextblock) return anchorBlockOf(node, $pos.before(depth));
  }
  return undefined;
}

/** The heading or paragraph the cursor is in, if it can hold an id. */
export function anchorBlockAtCursor(editor: Editor): AnchorBlock | undefined {
  return anchorBlockAround(editor.state.doc, editor.state.selection.from);
}

/** The pending highlight clear of each editor, so a second reveal restarts it. */
const clearTimers = new WeakMap<Editor, ReturnType<typeof setTimeout>>();

/**
 * Scrolls the page to the heading or block with id `anchor`, puts the cursor
 * at its start and marks it for a moment. False when the page has no such
 * block (it was deleted).
 */
export function revealAnchor(editor: Editor, anchor: string): boolean {
  if (editor.isDestroyed) return false;
  const found = findAnchor(editor.state.doc, anchor);
  if (!found) return false;
  const { pos, node } = found;
  const { tr } = editor.state;
  tr.setSelection(TextSelection.create(tr.doc, pos + 1)).setMeta(highlightKey, {
    from: pos,
    to: pos + node.nodeSize,
  });
  editor.view.dispatch(tr);
  editor.view.dom.focus({ preventScroll: true });
  const dom = editor.view.nodeDOM(pos);
  if (dom instanceof HTMLElement) {
    dom.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  clearTimeout(clearTimers.get(editor));
  clearTimers.set(
    editor,
    setTimeout(() => {
      if (editor.isDestroyed) return;
      editor.view.dispatch(editor.state.tr.setMeta(highlightKey, 'clear'));
    }, HIGHLIGHT_MS),
  );
  return true;
}
