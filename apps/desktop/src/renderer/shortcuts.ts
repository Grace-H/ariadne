import type {
  RecentItem,
  RecentTarget,
  Shortcut,
  ShortcutKind,
  Shortcuts,
  ShortcutTarget,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../ipc.ts';
import { el } from './dom.ts';
import { prependIcon } from './page-icons/icon-label.ts';
import { latestAnswer, type Asked } from './latest-answer.ts';
import { createFoldSet } from './fold-set.ts';
import { icon, setIcon } from './icons.ts';
import { markKind, untitledItem } from './item-kinds.ts';

export interface ShortcutsOptions {
  /** Where Favourites are drawn. */
  root: HTMLElement;
  api: Pick<AriadneBridge, 'call' | 'onHostEvent'>;
  /** Opens a page, task, conversation, message or run the user picked. */
  open(target: RecentTarget): void;
  /** A title typed but not saved yet, shown over the stored one. */
  localTitle?(target: RecentTarget): string | undefined;
  /** A page's icon, shown before its title; empty for none. */
  pageIcon?(id: string): string;
  onError(error: unknown): void;
  /**
   * Called with both lists, local titles included, on each draw: Recent
   * shows on Home and in Ctrl+K, not in the sidebar.
   */
  onChange?(lists: Shortcuts): void;
}

/** A toggle that stars and unstars whatever it is pointed at. */
export interface StarButton {
  readonly element: HTMLButtonElement;
  /** Points the button at an item, or hides it when given none. */
  show(id: string | undefined): void;
}

export interface ShortcutsView {
  /** Fetches both lists again, for example after a reconnect. */
  refresh(): Promise<void>;
  /** Redraws with the latest local titles. */
  render(): void;
  /** Fetches the lists soon, after this window changed pages or tasks. */
  changed(): void;
  /** Records that the user opened a page, task, conversation, message or run. */
  opened(target: RecentTarget): void;
  /** Marks the open page, task or conversation in Favourites. */
  setCurrent(target: RecentTarget | undefined): void;
  /** The item marked open now, if any. */
  current(): RecentTarget | undefined;
  /**
   * What a view that shows one message or run at a time tells Recent: it
   * records each one shown and marks it open, and as the view hides, marks
   * the page behind (`behind`) open again.
   */
  follow(kind: 'mail' | 'run', behind: () => string | undefined): ShownItems;
  /** Recent as last fetched, latest first, with titles typed but not saved. */
  recent(): RecentItem[];
  isStarred(target: ShortcutTarget): boolean;
  /** Stars an item that isn't starred yet, and unstars one that is. */
  toggle(target: ShortcutTarget): Promise<void>;
  /** A star toggle for one kind of item, kept in step with Favourites. */
  starButton(kind: ShortcutKind): StarButton;
}

/** Tells Recent what a view shows; see `ShortcutsView.follow`. */
export interface ShownItems {
  /** The view shows item `id`, or none. */
  shown(id: string | undefined): void;
  /** The view was hidden. */
  hidden(): void;
}

const same = (a: RecentTarget | undefined, b: RecentTarget) =>
  a?.kind === b.kind && a.id === b.id;

/**
 * The sidebar's Favourites, and the Recent list that Home's Jump back in and
 * Ctrl+K show. Both lists live in the host, so they survive a restart and
 * match in every window; this view fetches them again whenever pages, tasks
 * or the lists change elsewhere (archiving a project changes Recent too).
 */
export function createShortcuts({
  root,
  api,
  open,
  localTitle = () => undefined,
  pageIcon = () => '',
  onError,
  onChange,
}: ShortcutsOptions): ShortcutsView {
  let lists: Shortcuts = { favourites: [], recent: [] };
  let current: RecentTarget | undefined;
  /** Requests: an older answer never replaces a newer one. */
  const requests = latestAnswer();
  /** The `order` of the request whose answer shows. */
  let applied = 0;
  const buttons = new Set<{ kind: ShortcutKind; sync(): void }>();
  /**
   * Stars and unstars sent and not answered yet, by item, with the request
   * that sent them. They win over any answer to an earlier request.
   */
  const pending = new Map<string, { starred: boolean; asked: Asked }>();
  const keyOf = (target: RecentTarget) => `${target.kind}:${target.id}`;

  /** Favourites folded shut in this window. */
  const folds = createFoldSet('ariadne:favourites-folded');
  const favourites = section('Favourites', 'shortcuts-favourites');
  root.replaceChildren(favourites.element);
  // Outside `root`, which hides itself when Favourites is empty.
  const announcer = el('div', { className: 'visually-hidden' });
  announcer.setAttribute('role', 'status');
  root.after(announcer);

  async function request(
    call: () => Promise<Shortcuts>,
    {
      before,
      asked = requests.ask(),
    }: { before?: () => void; asked?: Asked } = {},
  ): Promise<void> {
    const result = await call();
    before?.();
    if (asked.order < applied) {
      render();
      return;
    }
    applied = asked.order;
    lists = result;
    render();
  }

  /** An item with the title typed but not saved yet, if any. */
  const titled = <Item extends RecentItem>(item: Item): Item => ({
    ...item,
    title: localTitle(item) ?? item.title,
  });

  /** Favourites as the host last said, less the ones being unstarred. */
  function shownFavourites(): Shortcuts['favourites'] {
    return lists.favourites.filter(
      (item) => pending.get(keyOf(item))?.starred !== false,
    );
  }

  function render(): void {
    const starred = shownFavourites();
    favourites.fill(starred);
    favourites.syncAdd();
    root.hidden = starred.length === 0;
    for (const button of buttons) button.sync();
    onChange?.({
      favourites: starred.map(titled),
      recent: lists.recent.map(titled),
    });
  }

  function section(name: string, id: string) {
    const element = el('section', { className: 'shortcuts-section' });
    element.setAttribute('aria-labelledby', id);
    const heading = el('h2', { id, className: 'sidebar-heading' });
    const fold = el('button', { type: 'button', className: 'section-fold' });
    fold.setAttribute('aria-expanded', 'true');
    fold.setAttribute('aria-controls', `${id}-list`);
    const add = el('button', { type: 'button', className: 'section-add' });
    const list = el('ul', { id: `${id}-list` });
    const head = el('div', { className: 'section-head' });
    heading.append(fold);
    head.append(heading, add);
    const draw = () => {
      const folded = folds.has(id);
      fold.setAttribute('aria-expanded', String(!folded));
      fold.replaceChildren(icon(folded ? 'chevronRight' : 'chevronDown'), name);
      list.hidden = folded;
    };
    fold.addEventListener('click', () => {
      folds.set(id, !folds.has(id));
      draw();
    });
    add.addEventListener('click', () => {
      if (current && (current.kind === 'page' || current.kind === 'task'))
        void toggle({ kind: current.kind, id: current.id }).catch(onError);
    });
    draw();
    element.append(head, list);
    return {
      element,
      /** Adding stars what is open: off when nothing is, or it is starred. */
      syncAdd() {
        setIcon(add, 'plus', 'Add the open page to favourites');
        add.disabled =
          !current ||
          (current.kind !== 'page' && current.kind !== 'task') ||
          isStarred(current);
      },
      fill(items: readonly Shortcut[]) {
        const hadFocus = list.contains(document.activeElement)
          ? (document.activeElement as HTMLElement).dataset.focusKey
          : undefined;
        list.replaceChildren(...items.map(entry));
        element.hidden = items.length === 0;
        if (hadFocus) {
          // The item itself, else a neighbour, else the page tree.
          const again =
            list.querySelector<HTMLElement>(
              `[data-focus-key="${CSS.escape(hadFocus)}"]`,
            ) ??
            list.querySelector<HTMLElement>('button') ??
            document.querySelector<HTMLElement>(
              '#page-tree [tabindex="0"], #page-tree [role="treeitem"]',
            );
          again?.focus();
        }
      },
    };
  }

  function entry(item: Shortcut): HTMLLIElement {
    const target: ShortcutTarget = { kind: item.kind, id: item.id };
    const title = localTitle(target) ?? item.title;
    const li = el('li', { className: 'shortcut' });
    li.dataset.kind = item.kind;
    const button = el('button');
    button.type = 'button';
    button.className = 'shortcut-open';
    button.dataset.focusKey = `${item.kind}:${item.id}:open`;
    if (same(current, target)) button.setAttribute('aria-current', 'page');
    if (item.key) {
      const key = el('span');
      key.className = 'task-key';
      key.textContent = item.key;
      button.append(key, ' ');
    }
    const label = el('span');
    label.className = 'label';
    label.textContent = title || untitledItem(item.kind);
    if (item.kind === 'page') prependIcon(label, pageIcon(item.id));
    button.append(label);
    markKind(button, item.kind);
    button.addEventListener('click', () => open(target));
    li.append(button);
    const unstar = el('button', { type: 'button', className: 'icon' });
    unstar.dataset.focusKey = `${item.kind}:${item.id}:unstar`;
    unstar.append(icon('star', 'filled'));
    const name = item.key
      ? `${item.key} ${title}`
      : title || untitledItem(item.kind);
    unstar.title = 'Remove from favourites';
    unstar.setAttribute('aria-label', `Remove ${name} from favourites`);
    unstar.addEventListener('click', () => {
      announcer.textContent = `Removed ${name} from favourites`;
      void toggle(target);
    });
    li.append(unstar);
    return li;
  }

  function isStarred(target: RecentTarget): boolean {
    const waiting = pending.get(keyOf(target));
    if (waiting) return waiting.starred;
    return lists.favourites.some((item) => same(item, target));
  }

  async function toggle(target: ShortcutTarget): Promise<void> {
    const starred = !isStarred(target);
    const key = keyOf(target);
    // Show the change at once; it holds until the host answers this call.
    const asked = requests.ask();
    pending.set(key, { starred, asked });
    render();
    const settle = () => {
      if (pending.get(key)?.asked === asked) pending.delete(key);
    };
    try {
      await request(() => api.call('shortcuts.star', { ...target, starred }), {
        before: settle,
        asked,
      });
    } catch (error) {
      settle();
      render();
      announcer.textContent = starred
        ? 'Could not add to favourites'
        : 'Could not remove from favourites';
      onError(error);
      void refresh().catch(() => undefined);
    }
  }

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /** Renames, moves and deletes come in bursts; one list is enough. */
  function changed(): void {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refresh().catch(() => undefined), 100);
  }
  /** Whether either list shows this conversation or run under another title. */
  const retitled = (
    kind: 'conversation' | 'run',
    { id, title }: { id: string; title: string },
  ) =>
    [...lists.favourites, ...lists.recent].some(
      (item) => item.kind === kind && item.id === id && item.title !== title,
    );
  api.onHostEvent((event) => {
    if (
      event.event === 'shortcuts.changed' ||
      event.event === 'pages.changed' ||
      event.event === 'tasks.changed' ||
      event.event === 'conversations.deleted' ||
      // Sent on every reply too; only a new title matters here.
      (event.event === 'conversations.changed' &&
        retitled('conversation', event.data.conversation)) ||
      (event.event === 'runs.changed' && retitled('run', event.data.run)) ||
      // Sent on every check too; only a message gone from Recent matters.
      (event.event === 'mail.changed' &&
        lists.recent.some((item) => item.kind === 'mail'))
    ) {
      changed();
    }
  });

  function refresh(): Promise<void> {
    return request(() => api.call('shortcuts.list'));
  }

  function opened(target: RecentTarget): void {
    // Recent is a convenience: a host that is away must not raise errors.
    void request(() => api.call('shortcuts.opened', target)).catch(
      () => undefined,
    );
  }

  return {
    refresh,
    render,
    changed,
    opened,
    setCurrent(target) {
      current = target;
      render();
    },
    current: () => current,
    follow(kind, behind) {
      return {
        shown(id) {
          const target: RecentTarget | undefined =
            id === undefined ? undefined : { kind, id };
          if (target ? same(current, target) : current === undefined) return;
          current = target;
          render();
          if (target) opened(target);
        },
        hidden() {
          if (current?.kind !== kind) return;
          const page = behind();
          current = page ? { kind: 'page', id: page } : undefined;
          render();
        },
      };
    },
    recent: () => lists.recent.map(titled),
    isStarred,
    toggle,
    starButton(kind) {
      const element = el(
        'button',
        { type: 'button', className: 'star', hidden: true },
        icon('star'),
      );
      let id: string | undefined;
      const sync = () => {
        const on = id !== undefined && isStarred({ kind, id });
        element.setAttribute('aria-pressed', String(on));
      };
      const label = `Favourite ${kind}`;
      element.setAttribute('aria-label', label);
      element.title = label;
      element.addEventListener('click', () => {
        if (id) void toggle({ kind, id });
      });
      buttons.add({ kind, sync });
      sync();
      return {
        element,
        show(next) {
          id = next;
          element.hidden = next === undefined;
          sync();
        },
      };
    },
  };
}
