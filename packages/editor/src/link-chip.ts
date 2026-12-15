import { Node, type Editor, type Range } from '@tiptap/core';
import {
  ANCHOR_LABEL_SEPARATOR,
  AnchorId,
  MAX_ANCHOR_TEXT_CHARS,
} from '@ariadne/contracts';
import { NodeSelection } from '@tiptap/pm/state';

/** What a link chip node needs from the app. */
export interface LinkChipOptions {
  /** The item's current title, or undefined when it no longer exists. */
  titleOf: (id: string) => string | undefined;
  /**
   * Opens the linked item; for a link to a heading or block of a page, its id
   * as `anchor`.
   */
  open: (id: string, anchor?: string) => void;
  /**
   * The words of the heading or block a link points at, undefined while they
   * are not known (the chip shows the words it was made with), or null when
   * the target is gone.
   */
  anchorLabel: (id: string, anchor: string) => string | null | undefined;
  /** False until titles have loaded, so chips don't look deleted meanwhile. */
  ready: () => boolean;
  /** The item's icon (an emoji) shown before its title, or empty for none. */
  iconOf: (id: string) => string;
}

/** What a chip does before the app tells it better. */
const DEFAULT_OPTIONS: LinkChipOptions = {
  titleOf: () => undefined,
  open: () => {},
  ready: () => true,
  iconOf: () => '',
  anchorLabel: () => undefined,
};

interface LinkChipStorage {
  /** Draws every chip again, after titles changed. */
  refresh: Set<() => void>;
}

/** How one kind of link chip is stored and shown. */
export interface LinkChipSpec {
  /** The node's name, which is also how it is stored in Yjs. */
  name: string;
  /** The attribute that holds the item's id, such as `pageId`. */
  idAttribute: string;
  /** The `data-` attribute on the chip's `<a>`, such as `page-link`. */
  dataAttribute: string;
  className: string;
  /** Whether a stored id is one of this kind's ids. */
  valid: (id: unknown) => id is string;
  /** Shown for an item that is gone, without a stored title. */
  goneText: string;
  /** The tooltip for an item that is gone. */
  goneTitle: string;
  /** The tooltip for an item that can be opened. */
  openTitle: string;
  /**
   * Said after the title to screen readers, such as `conversation`, when
   * the chip is not a page link.
   */
  kindLabel?: string;
  /**
   * A second attribute that tells apart links to the same item, such as
   * the line of a file, kept as `data-<attribute>` when copied.
   */
  detail?: ChipDetail;
  /**
   * The chip may point at a heading or block of the item, kept as `anchor`
   * (its id) and `anchorText` (its words when linked) and shown after the
   * title as `Title › Heading`.
   */
  anchored?: boolean;
}

/** A second attribute of a chip, shown after its title. */
interface ChipDetail {
  attribute: string;
  /** The stored value read from a copied chip, or null for none. */
  parse(value: string | null): unknown;
  /** What follows the title, such as `:42`, or '' for none. */
  suffix(value: unknown): string;
}

/**
 * An inline link to another item (a page, a conversation), shown as a chip
 * with the item's current title. `title` keeps the title it had when linked,
 * for an item that is gone or whose title has not loaded yet.
 */
export function linkChipNode(spec: LinkChipSpec) {
  const dataKey = spec.dataAttribute.replace(/-(\w)/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
  return Node.create<LinkChipOptions, LinkChipStorage>({
    name: spec.name,
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,

    addOptions: () => ({ ...DEFAULT_OPTIONS }),

    addStorage() {
      return { refresh: new Set() };
    },

    addAttributes() {
      return {
        [spec.idAttribute]: { default: '' },
        title: { default: '' },
        ...(spec.detail ? { [spec.detail.attribute]: { default: null } } : {}),
        ...(spec.anchored
          ? { anchor: { default: null }, anchorText: { default: null } }
          : {}),
      };
    },

    parseHTML() {
      return [
        {
          tag: `a[data-${spec.dataAttribute}]`,
          // Ahead of the Link mark, which also matches <a>.
          priority: 60,
          getAttrs: (element) => parseChip(spec, element),
        },
      ];
    },

    renderHTML({ node }) {
      // Copied chips carry the item's current title.
      const id = String(node.attrs[spec.idAttribute]);
      const title = this.options.titleOf(id) ?? String(node.attrs.title);
      return [
        'a',
        {
          class: spec.className,
          [`data-${spec.dataAttribute}`]: id,
          ...detailData(spec, node.attrs),
          ...anchorData(spec, node.attrs),
        },
        (title || 'Untitled') + chipTail(spec, this.options, node.attrs),
      ];
    },

    renderText({ node }) {
      const id = String(node.attrs[spec.idAttribute]);
      return (
        (this.options.titleOf(id) ?? String(node.attrs.title)) +
        chipTail(spec, this.options, node.attrs)
      );
    },

    addNodeView() {
      const openable = (id: unknown): id is string =>
        canOpen(spec, this.options, id);
      return ({ node: initial }) => {
        let node = initial;
        const dom = Object.assign(document.createElement('a'), {
          className: spec.className,
          contentEditable: 'false',
        });
        const draw = () => {
          const id = String(node.attrs[spec.idAttribute]);
          dom.dataset[dataKey] = id;
          drawChip(dom, spec, this.options, {
            id,
            stored: String(node.attrs.title),
            suffix: chipTail(spec, this.options, node.attrs),
            anchor: anchorOf(spec, node.attrs),
          });
        };
        draw();
        // A click opens the item; selecting it to move or delete stays on
        // the keyboard, where Enter opens it.
        dom.addEventListener('click', (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          const id: unknown = node.attrs[spec.idAttribute];
          if (openable(id))
            openChip(this.options, id, anchorOf(spec, node.attrs));
        });
        this.storage.refresh.add(draw);
        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            node = next;
            draw();
            return true;
          },
          destroy: () => this.storage.refresh.delete(draw),
        };
      };
    },

    addKeyboardShortcuts() {
      return {
        Enter: ({ editor }) => {
          const { selection } = editor.state;
          if (
            !(selection instanceof NodeSelection) ||
            selection.node.type.name !== spec.name
          ) {
            return false;
          }
          const id: unknown = selection.node.attrs[spec.idAttribute];
          if (canOpen(spec, this.options, id)) {
            openChip(this.options, id, anchorOf(spec, selection.node.attrs));
          }
          return true;
        },
      };
    },
  });
}

/**
 * Whether a chip opens its item: one that exists, or any while titles still
 * load, so the app shows the item or why it cannot yet instead of nothing.
 */
function canOpen(
  spec: LinkChipSpec,
  options: LinkChipOptions,
  id: unknown,
): id is string {
  return (
    spec.valid(id) && (options.titleOf(id) !== undefined || !options.ready())
  );
}

/** A copied chip's attributes, or false when it is not one of this kind. */
function parseChip(
  spec: LinkChipSpec,
  element: HTMLElement,
): Record<string, unknown> | false {
  const id = element.getAttribute(`data-${spec.dataAttribute}`);
  if (!spec.valid(id)) return false;
  const { detail } = spec;
  if (!detail) {
    // Pasted HTML is untrusted: keep a well-formed id and a short text.
    const raw = element.getAttribute('data-anchor') ?? '';
    const anchor = AnchorId.safeParse(raw).success ? raw : '';
    if (!spec.anchored || !anchor) {
      return { [spec.idAttribute]: id, title: element.textContent };
    }
    // A copied chip's text is `Title › words`; the title is without them.
    const words = (element.getAttribute('data-anchor-text') ?? '').slice(
      0,
      MAX_ANCHOR_TEXT_CHARS,
    );
    const tail = `${ANCHOR_LABEL_SEPARATOR}${words}`;
    const text = element.textContent;
    return {
      [spec.idAttribute]: id,
      title: text.endsWith(tail) ? text.slice(0, -tail.length) : text,
      anchor,
      anchorText: words,
    };
  }
  const value = detail.parse(element.getAttribute(`data-${detail.attribute}`));
  // The copied text carries the detail; the title is without it.
  const text = element.textContent;
  const suffix = detail.suffix(value);
  return {
    [spec.idAttribute]: id,
    title:
      suffix && text.endsWith(suffix) ? text.slice(0, -suffix.length) : text,
    [detail.attribute]: value,
  };
}

/** The `data-` attribute that keeps a chip's detail when copied, if any. */
function detailData(
  spec: LinkChipSpec,
  attrs: Record<string, unknown>,
): Record<string, string> {
  const { detail } = spec;
  if (!detail?.suffix(attrs[detail.attribute])) return {};
  return { [`data-${detail.attribute}`]: String(attrs[detail.attribute]) };
}

/** Opens the item, at its heading or block when the chip points at one. */
function openChip(options: LinkChipOptions, id: string, anchor: string): void {
  if (anchor) options.open(id, anchor);
  else options.open(id);
}

/** The id of the heading or block a chip points at, or ''. */
function anchorOf(spec: LinkChipSpec, attrs: Record<string, unknown>): string {
  return spec.anchored && typeof attrs.anchor === 'string' ? attrs.anchor : '';
}

/** What follows a chip's title: its detail, then ` › Heading` for an anchor. */
function chipTail(
  spec: LinkChipSpec,
  options: LinkChipOptions,
  attrs: Record<string, unknown>,
): string {
  const id = String(attrs[spec.idAttribute]);
  return suffixOf(spec, attrs) + anchorSuffix(spec, options, id, attrs);
}

/** The words a chip's anchor had when it was linked, or ''. */
function anchorWords(attrs: Record<string, unknown>): string {
  return typeof attrs.anchorText === 'string' ? attrs.anchorText : '';
}

/** The `data-` attributes that keep a chip's anchor when copied. */
function anchorData(
  spec: LinkChipSpec,
  attrs: Record<string, unknown>,
): Record<string, string> {
  const anchor = anchorOf(spec, attrs);
  if (!anchor) return {};
  return {
    'data-anchor': anchor,
    'data-anchor-text': anchorWords(attrs),
  };
}

/** ` › Heading` after a chip's title, for a link to a heading or block. */
function anchorSuffix(
  spec: LinkChipSpec,
  options: LinkChipOptions,
  id: string,
  attrs: Record<string, unknown>,
): string {
  const anchor = anchorOf(spec, attrs);
  if (!anchor) return '';
  const label = options.anchorLabel(id, anchor);
  const words =
    (typeof label === 'string' ? label : '') || anchorWords(attrs) || 'section';
  return ANCHOR_LABEL_SEPARATOR + words;
}

/** What follows a chip's title: its detail, such as a file's `:42`. */
function suffixOf(spec: LinkChipSpec, attrs: Record<string, unknown>): string {
  return spec.detail ? spec.detail.suffix(attrs[spec.detail.attribute]) : '';
}

/**
 * Draws a chip for item `id`: its current title, or the stored one once
 * gone, then `suffix`.
 */
function drawChip(
  dom: HTMLElement,
  spec: LinkChipSpec,
  options: LinkChipOptions,
  {
    id,
    stored,
    suffix,
    anchor = '',
  }: { id: string; stored: string; suffix: string; anchor?: string },
): void {
  const title = options.titleOf(id);
  const gone = title === undefined && options.ready();
  dom.classList.toggle('missing', gone);
  // Drawn by the stylesheet in place of the usual mark.
  const icon = gone ? '' : options.iconOf(id);
  if (icon) dom.dataset.icon = icon;
  else delete dom.dataset.icon;
  dom.textContent =
    (gone ? stored || spec.goneText : (title ?? stored) || 'Untitled') + suffix;
  // A heading or block that was deleted: the link still opens the page.
  const lost = !gone && !!anchor && options.anchorLabel(id, anchor) === null;
  dom.classList.toggle('anchor-missing', lost);
  dom.title = gone
    ? spec.goneTitle
    : lost
      ? 'That heading or block was removed. Opens the page.'
      : spec.openTitle;
  if (spec.kindLabel) {
    dom.setAttribute('aria-label', `${dom.textContent}, ${spec.kindLabel}`);
  }
}

/** Shows every chip of one kind with its current title again. */
export function refreshLinkChips(editor: Editor, name: string): void {
  const storage = (
    editor.storage as unknown as Record<string, LinkChipStorage | undefined>
  )[name];
  for (const draw of storage?.refresh ?? []) draw();
}

/** Replaces `range` (the typed `[[query`) with a chip, then a space. */
export function insertLinkChip(
  editor: Editor,
  range: Range,
  name: string,
  attrs: Record<string, string>,
): boolean {
  return editor
    .chain()
    .focus()
    .insertContentAt(range, [
      { type: name, attrs },
      { type: 'text', text: ' ' },
    ])
    .run();
}
