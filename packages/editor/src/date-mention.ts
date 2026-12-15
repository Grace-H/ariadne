import { DateMention } from '@ariadne/contracts';
import { Node, type Editor, type Range } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import {
  dismissSuggest,
  suggestKey,
  suggestPlugin,
  type FindQuery,
  type SuggestMenu,
} from './suggest.ts';

const menuKey = suggestKey('dateMentionMenu');

export interface DateTools {
  menu: SuggestMenu;
  edit(date: DateMention, save: (date: DateMention) => void): () => void;
}

/** Leave email addresses, punctuation and ordinary prose alone. */
const findDate: FindQuery = (before, cursor) => {
  const tail = before.slice(-52);
  const at = tail.lastIndexOf('@');
  if (
    at < 0 ||
    (at === 0 ? tail.length !== before.length : !/[\s([{]/.test(tail[at - 1]!))
  )
    return;
  const query = tail.slice(at + 1);
  if (!/^[a-zA-Z0-9-][a-zA-Z0-9 -]{0,48}[a-zA-Z0-9]$/.test(query)) return;
  return { query, range: { from: cursor - query.length - 1, to: cursor } };
};

export function dismissDateMenu(editor: Editor) {
  dismissSuggest(editor, menuKey);
}

export function insertDateMention(editor: Editor, range: Range, day: string) {
  return editor
    .chain()
    .focus()
    .insertContentAt(range, [
      { type: 'dateMention', attrs: { day } },
      { type: 'text', text: ' ' },
    ])
    .run();
}

function readDate(attrs: Record<string, unknown>) {
  return DateMention.safeParse({
    day: attrs.day,
    time: attrs.time ?? undefined,
  }).data;
}

function label(date: DateMention | undefined) {
  if (!date) return 'Invalid date';
  return date.time ? date.day + ' · Remind at ' + date.time : date.day;
}

export const DateChip = Node.create<{ tools: DateTools | undefined }>({
  name: 'dateMention',
  group: 'inline',
  inline: true,
  atom: true,
  priority: 110,
  addAttributes() {
    return { day: { default: '' }, time: { default: null } };
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-date-mention]',
        getAttrs: (element) => {
          const parsed = DateMention.safeParse({
            day: element.dataset.dateMention,
            time: element.dataset.reminder,
          });
          return parsed.data ?? false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    const date = readDate(node.attrs);
    return [
      'span',
      {
        class: 'date-mention',
        'data-date-mention': date?.day,
        'data-reminder': date?.time,
      },
      label(date),
    ];
  },
  renderText: ({ node }) => label(readDate(node.attrs)),
  addProseMirrorPlugins() {
    const tools = this.options.tools;
    return tools ? [suggestPlugin(menuKey, findDate, tools.menu)] : [];
  },
  addNodeView() {
    const tools = this.options.tools;
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'date-mention';
      dom.textContent = label(readDate(node.attrs));
      dom.contentEditable = 'false';
      let close: (() => void) | undefined;
      if (tools) {
        dom.title = 'Edit date or reminder (Enter)';
        dom.setAttribute('role', 'button');
        dom.setAttribute(
          'aria-label',
          label(readDate(node.attrs)) + '. Edit date or reminder',
        );
        dom.addEventListener('click', () => {
          if (!editor.isEditable) return;
          const date = readDate(node.attrs);
          if (!date) return;
          close = tools.edit(date, (next) => {
            const pos = getPos();
            if (
              pos === undefined ||
              editor.isDestroyed ||
              !editor.isEditable ||
              !editor.state.doc.nodeAt(pos)?.eq(node)
            )
              return;
            editor.view.dispatch(
              editor.state.tr.setNodeMarkup(pos, undefined, {
                day: next.day,
                time: next.time ?? null,
              }),
            );
          });
        });
      }
      return { dom, destroy: () => close?.() };
    };
  },
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        if (
          !this.options.tools ||
          !(selection instanceof NodeSelection) ||
          selection.node.type !== this.type
        )
          return false;
        const chip = editor.view.nodeDOM(selection.from);
        if (!(chip instanceof HTMLElement)) return false;
        chip.click();
        return true;
      },
    };
  },
});
