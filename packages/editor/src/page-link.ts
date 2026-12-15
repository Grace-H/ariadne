import { PageId, parsePageHref } from '@ariadne/contracts';
import { Extension, type Editor, type Range } from '@tiptap/core';
import { insertLinkChip, linkChipNode, refreshLinkChips } from './link-chip.ts';
import {
  dismissSuggest,
  suggestKey,
  suggestOpen,
  suggestPlugin,
  type SuggestMenu,
  type SuggestQuery,
} from './suggest.ts';

/** Name of the node for a link to another page. */
export const PAGE_LINK_NODE = 'pageLink';

/**
 * A link to another page, shown as a chip with that page's current title.
 * `title` keeps the title it had when linked, for a page that is gone.
 */
export const PageLink = linkChipNode({
  name: PAGE_LINK_NODE,
  idAttribute: 'pageId',
  dataAttribute: 'page-link',
  className: 'page-link',
  valid: (id): id is string => PageId.safeParse(id).success,
  goneText: 'Deleted page',
  goneTitle: 'This page was deleted',
  openTitle: 'Open page',
  anchored: true,
});

/**
 * A link copied from the page menu, or from the menu of a heading or block,
 * becomes a chip in this workspace.
 */
export function pastePageLink(
  editor: Editor,
  data: DataTransfer | null,
  titleOf: ((id: string) => string | undefined) | undefined,
  anchorLabel?: (id: string, anchor: string) => string | null | undefined,
): boolean {
  const text = data?.getData('text/plain').trim();
  const target = text ? parsePageHref(text) : undefined;
  const title = target ? titleOf?.(target.pageId) : undefined;
  if (!target || title === undefined) return false;
  const words = target.anchor
    ? anchorLabel?.(target.pageId, target.anchor)
    : undefined;
  return insertPageLink(editor, editor.state.selection, {
    id: target.pageId,
    title,
    ...(target.anchor
      ? { anchor: { id: target.anchor, text: words ?? '' } }
      : {}),
  });
}

/** Shows every chip's current title again, after pages were renamed. */
export function refreshPageLinks(editor: Editor): void {
  refreshLinkChips(editor, PAGE_LINK_NODE);
}

/** Replaces `range` (the typed `[[query`) with a link to a page. */
export function insertPageLink(
  editor: Editor,
  range: Range,
  page: { id: string; title: string; anchor?: { id: string; text: string } },
): boolean {
  return insertLinkChip(editor, range, PAGE_LINK_NODE, {
    pageId: page.id,
    title: page.title,
    ...(page.anchor
      ? { anchor: page.anchor.id, anchorText: page.anchor.text }
      : {}),
  });
}

// ── Typing [[ ───────────────────────────────────────────────────────────────

/** What the user is typing after `[[`, and where. */
export type LinkQuery = SuggestQuery;
export type PageLinkMenu = SuggestMenu;

const menuKey = suggestKey('pageLinkMenu');

/** Longest query; past this, `[[` is just text. */
const MAX_QUERY = 100;
/** `[[` and what follows it, up to the cursor; chips (U+FFFC) end it. */
const OPEN = /\[\[([^[\]\n\ufffc]*)$/;

/** The `[[query` before the cursor, if the cursor is in plain text. */
export function findLinkQuery(
  textBefore: string,
  cursor: number,
): { query: string; range: Range } | undefined {
  const match = OPEN.exec(textBefore.slice(-(MAX_QUERY + 2)));
  if (!match) return undefined;
  return {
    query: match[1]!,
    range: { from: cursor - match[0].length, to: cursor },
  };
}

/**
 * Watches for `[[` in text and hands the query to `menu`, which shows the
 * pages to pick from and calls `insertPageLink` with the choice.
 */
export const PageLinkSuggest = Extension.create<{
  menu: PageLinkMenu | undefined;
}>({
  name: 'pageLinkSuggest',

  addOptions() {
    return { menu: undefined };
  },

  addProseMirrorPlugins() {
    const menu = this.options.menu;
    return menu ? [suggestPlugin(menuKey, findLinkQuery, menu)] : [];
  },
});

/** Closes the `[[` menu, as Escape does, until a new `[[` is typed. */
export function dismissLinkMenu(editor: Editor): void {
  dismissSuggest(editor, menuKey);
}

/** True while the `[[` menu is open in this editor. */
export function linkMenuOpen(editor: Editor): boolean {
  return suggestOpen(editor, menuKey);
}
