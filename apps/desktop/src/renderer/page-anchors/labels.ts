import { anchorBlocks, refreshPageLinks, type Editor } from '@ariadne/editor';
import { latestAnswerPer } from '../latest-answer.ts';
import type { Shell } from '../shell.ts';

/** Most pages whose headings and blocks are remembered. */
const MAX_REMEMBERED_PAGES = 40;

/** Most blocks just linked to that are remembered. */
const MAX_REMEMBERED_BLOCKS = 100;

/**
 * How long the words of a block just linked to are trusted over what the
 * host says: its page may not have saved the new id yet.
 */
const REMEMBER_MS = 15_000;

/** How long a page takes to save a block's new id, at most. */
const SAVED_MS = 3_000;

/** How long a page that could not be read waits before it is asked again. */
const RETRY_MS = 10_000;

/** How long typing waits before chips to the open page show new words. */
const REDRAW_MS = 300;

/** Drops the oldest entries of `map` until it holds `max`. */
export function bound<K, V>(map: Map<K, V>, max: number): void {
  for (const old of map.keys()) {
    if (map.size <= max) return;
    map.delete(old);
  }
}

export interface AnchorLabels {
  /**
   * The words of the heading or block `anchor` of page `id`: undefined while
   * they are not known, null once the page has no such block.
   */
  label(id: string, anchor: string): string | null | undefined;
  /** Knows the words of a block just linked to, before its page saved its id. */
  remember(id: string, anchor: string, text: string): void;
  /** Page `id` was edited: what was read of it is read again. */
  edited(id: string): void;
  /** Draws the open page's links again. */
  redraw(): void;
  /** Keeps links on the open page showing the words of its own blocks. */
  watch(editor: Editor): void;
}

/**
 * The words a link shows after its page's title: those of the open page come
 * from its editor, those of other pages from the host, kept for a few pages.
 */
export function createAnchorLabels(shell: Shell): AnchorLabels {
  /** Headings and blocks of pages other than the open one, by page id. */
  const pages = new Map<string, Map<string, string>>();
  const remembered = new Map<string, { text: string; at: number }>();
  const loads = latestAnswerPer<string>();
  /** Pages being read now, or failed lately, so a redraw does not ask again. */
  const reading = new Set<string>();
  let own:
    { doc: Editor['state']['doc']; words: Map<string, string> } | undefined;
  /** Whether a link to the open page's own blocks was drawn. */
  let ownUsed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const redraw = () => {
    const editor = shell.current?.editor;
    if (editor && !editor.isDestroyed) refreshPageLinks(editor);
  };

  function ownWords(editor: Editor): Map<string, string> {
    const { doc } = editor.state;
    if (own?.doc !== doc) {
      const words = new Map<string, string>();
      for (const block of anchorBlocks(doc)) {
        if (block.anchor) words.set(block.anchor, block.text);
      }
      own = { doc, words };
    }
    return own.words;
  }

  /** Reads page `id`'s headings and blocks from the host, and redraws. */
  function load(id: string): void {
    const asked = loads.ask(id);
    const started = Date.now();
    shell.api
      .call('anchors.labels', { id })
      .then(({ anchors }) => {
        reading.delete(id);
        if (asked.stale()) return;
        // What the host says now beats what was remembered a few seconds ago.
        for (const [key, entry] of remembered) {
          if (key.startsWith(`${id}#`) && started - entry.at > SAVED_MS) {
            remembered.delete(key);
          }
        }
        pages.delete(id);
        pages.set(id, new Map(anchors.map((a) => [a.anchor, a.text])));
        bound(pages, MAX_REMEMBERED_PAGES);
        redraw();
      })
      .catch(() => {
        // A page that cannot be read keeps its links as they were made.
        setTimeout(() => reading.delete(id), RETRY_MS);
      });
  }

  return {
    label(id, anchor) {
      const session = shell.current;
      if (session?.id === id) {
        ownUsed = true;
        return ownWords(session.editor).get(anchor) ?? null;
      }
      const known = pages.get(id);
      if (!known && !reading.has(id)) {
        reading.add(id);
        load(id);
      }
      const lately = remembered.get(`${id}#${anchor}`);
      const text =
        known?.get(anchor) ??
        (lately && Date.now() - lately.at < REMEMBER_MS
          ? lately.text
          : undefined);
      if (text !== undefined) return text;
      if (known) return null;
      return undefined;
    },
    remember(id, anchor, text) {
      remembered.set(`${id}#${anchor}`, { text, at: Date.now() });
      bound(remembered, MAX_REMEMBERED_BLOCKS);
    },
    edited(id) {
      // A page still being read first is read again: its answer is older.
      if (!pages.has(id) && !reading.has(id)) return;
      // The open page reads its own editor; forget what was read of it, so
      // that leaving it reads it again.
      if (shell.current?.id === id) pages.delete(id);
      else load(id);
    },
    redraw,
    watch(editor) {
      ownUsed = false;
      editor.on('update', () => {
        if (!ownUsed || timer) return;
        timer = setTimeout(() => {
          timer = undefined;
          if (!editor.isDestroyed) refreshPageLinks(editor);
        }, REDRAW_MS);
      });
    },
  };
}
