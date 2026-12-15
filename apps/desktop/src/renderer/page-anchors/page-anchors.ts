import {
  pageHref,
  type AnchorChoice,
  type AnchorKind,
  type Page,
} from '@ariadne/contracts';
import {
  anchorChoices,
  ensureAnchorAt,
  revealAnchor,
  type BlockLinkTarget,
  type Editor,
  type PageEditorOptions,
} from '@ariadne/editor';
import { latestAnswerPer } from '../latest-answer.ts';
import type { Shell } from '../shell.ts';
import { addCopyBlockLinkCommand, createBlockMenu } from './block-menu.ts';
import { bound, createAnchorLabels } from './labels.ts';

/** Most lists of choices (per page, kind and query) remembered for the menu. */
const MAX_REMEMBERED_LISTS = 30;

/** Most choices the `[[Page#` menu lists. */
const MENU_CHOICES = 8;

export interface PageAnchors {
  /** What the page editor needs to link to, open and copy links to blocks. */
  readonly editorOptions: Pick<
    PageEditorOptions,
    'pageAnchorLabel' | 'copyBlockLink' | 'blockMenu'
  >;
  /** Opens a page, and scrolls to its heading or block when given one. */
  open(pageId: string, anchor?: string): Promise<void>;
  /** Headings or paragraphs of `page` for `[[Page#`, as far as known now. */
  choices(page: Page, kind: AnchorKind, filter: string): AnchorChoice[];
  /** Gives the chosen heading or block an id, and returns it with its words. */
  ensure(
    page: Page,
    choice: AnchorChoice,
  ): Promise<{ id: string; text: string } | undefined>;
  /** Keeps links on the open page showing the words of what they point at. */
  watch(editor: Editor): void;
  /** Draws the open page's links again, after it opened. */
  redraw(): void;
}

/**
 * Links to a heading or block of a page: the words they show, following
 * renames and moves, opening them at the block, and copying them from a
 * block's menu or Ctrl+Alt+K. `onChoices` runs when more choices for the
 * `[[Page#` menu arrived.
 */
export function createPageAnchors(
  shell: Shell,
  onChoices: () => void,
): PageAnchors {
  const { api } = shell;
  const words = createAnchorLabels(shell);
  const lists = new Map<string, AnchorChoice[]>();
  const listLoads = latestAnswerPer<string>();

  async function copy(target: BlockLinkTarget): Promise<void> {
    const id = shell.current?.id;
    if (!id) return;
    words.remember(id, target.anchor, target.text);
    await api.copyText(pageHref(id, target.anchor));
    shell.showNotice(
      target.kind === 'heading' ? 'Heading link copied.' : 'Block link copied.',
    );
  }
  const copyBlockLink = (target: BlockLinkTarget) => shell.run(copy(target));

  addCopyBlockLinkCommand(shell, copyBlockLink);

  api.onHostEvent((event) => {
    if (event.event !== 'pages.edited') return;
    for (const id of event.data.ids) {
      words.edited(id);
      for (const key of lists.keys()) {
        if (key.startsWith(id)) lists.delete(key);
      }
    }
    onChoices();
  });

  function choices(
    page: Page,
    kind: AnchorKind,
    filter: string,
  ): AnchorChoice[] {
    const session = shell.current;
    // The open page is read from the editor: its newest words may not be saved.
    if (session?.id === page.id) {
      return anchorChoices(
        session.editor.state.doc,
        kind,
        filter,
        MENU_CHOICES,
      );
    }
    const key = `${page.id}|${kind}|${filter}`;
    const known = lists.get(key);
    if (known) return known;
    const asked = listLoads.ask(key);
    api
      .call('anchors.list', {
        id: page.id,
        kind,
        query: filter,
        limit: MENU_CHOICES,
      })
      .then(({ anchors }) => {
        if (asked.stale()) return;
        lists.set(key, anchors);
        bound(lists, MAX_REMEMBERED_LISTS);
        onChoices();
      })
      .catch(() => {});
    return [];
  }

  async function ensure(
    page: Page,
    choice: AnchorChoice,
  ): Promise<{ id: string; text: string } | undefined> {
    const session = shell.current;
    let made: { id: string; text: string } | undefined;
    if (session?.id === page.id) {
      const found = anchorChoices(
        session.editor.state.doc,
        choice.kind,
        '',
        Number.MAX_SAFE_INTEGER,
      ).find((c) => c.index === choice.index && c.text === choice.text);
      const id = found && ensureAnchorAt(session.editor, found.pos);
      made = id ? { id, text: choice.text } : undefined;
    } else {
      const { kind, index, text } = choice;
      const done = await api.call('anchors.ensure', {
        id: page.id,
        kind,
        index,
        text,
      });
      made = { id: done.anchor, text: done.text };
    }
    if (made) words.remember(page.id, made.id, made.text);
    return made;
  }

  async function open(pageId: string, anchor?: string): Promise<void> {
    shell.focusedId = pageId;
    await shell.openPage(pageId);
    const session = shell.current;
    if (!anchor || session?.id !== pageId) return;
    if (!revealAnchor(session.editor, anchor)) {
      shell.showNotice('That heading or block is gone. Opened the page.');
    }
  }

  return {
    editorOptions: {
      pageAnchorLabel: words.label,
      copyBlockLink,
      blockMenu: createBlockMenu(copyBlockLink),
    },
    open,
    choices,
    ensure,
    watch: words.watch,
    redraw: words.redraw,
  };
}
