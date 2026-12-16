import { anyProject } from '../../archived-projects.ts';
import { el } from '../../dom.ts';
import { icon } from '../../icons.ts';
import type { Shell } from '../../shell.ts';
import {
  archiveEntries,
  archiveMeta,
  type ArchiveEntry,
} from './archive-list.ts';

export interface ArchiveViewOptions {
  /** The `<details>` element the Archive is drawn in. */
  root: HTMLDetailsElement;
  shell: Shell;
  /** Puts an archived page back in the tree. */
  restore(id: string): Promise<void>;
}

export interface ArchiveView {
  /** Draws the list again, after pages or projects changed. */
  render(): void;
  /** Enables the buttons while the host is connected. */
  setConnected(connected: boolean): void;
}

/** One archived page: its title opens it, Restore puts it back. */
function archiveRow(
  entry: ArchiveEntry,
  {
    meta,
    connected,
    open,
    restore,
  }: {
    meta: string;
    connected: boolean;
    open(id: string): void;
    restore(id: string): void;
  },
): HTMLLIElement {
  const { page } = entry;
  const title = page.title || 'Untitled';
  const opener = el('button', {
    type: 'button',
    className: 'label archive-open',
    textContent: title,
    title,
  });
  opener.dataset.focusKey = `${page.id}:open`;
  opener.addEventListener('click', () => open(page.id));
  const back = el('button', { type: 'button', textContent: 'Restore' });
  back.setAttribute('aria-label', `Restore, ${title}`);
  back.dataset.focusKey = `${page.id}:restore`;
  back.disabled = !connected;
  back.addEventListener('click', () => restore(page.id));
  const li = el(
    'li',
    { className: 'trash-item' },
    opener,
    el('span', { className: 'trash-meta', textContent: meta }),
    el('span', { className: 'trash-actions' }, back),
  );
  li.dataset.id = page.id;
  return li;
}

/**
 * The Archive at the foot of the sidebar (#1226): the pages put away, with a
 * count, each with a Restore button. It is drawn from the page list the
 * sidebar already holds, so it follows changes made in other windows or by
 * agents at once, with no request of its own.
 */
export function createArchiveView({
  root,
  shell,
  restore,
}: ArchiveViewOptions): ArchiveView {
  const count = el('span', { className: 'trash-count' });
  const summary = el(
    'summary',
    {},
    icon('archive'),
    el('span', { className: 'sidebar-heading', textContent: 'Archive' }),
    count,
  );
  const note = el('p', {
    className: 'trash-note',
    textContent:
      'Archived pages leave the tree. Search and links still find them.',
  });
  const list = el('ul', { className: 'trash-list' });
  list.setAttribute('aria-label', 'Archived pages');
  const none = el('p', {
    className: 'trash-note',
    textContent: 'Nothing is archived. Choose ⋯ › Archive on a page.',
  });
  const announcer = el('div', { className: 'visually-hidden' });
  announcer.setAttribute('role', 'status');
  root.replaceChildren(summary, note, list, none, announcer);
  let connected = false;

  const projectName = ({ page }: ArchiveEntry) =>
    anyProject(shell, page.projectId ?? undefined)?.name;
  const row = (entry: ArchiveEntry) =>
    archiveRow(entry, {
      meta: archiveMeta(entry, projectName(entry)),
      connected,
      open(id) {
        shell.showPages(id);
        shell.run(shell.openPage(id));
      },
      restore: (id) => shell.run(restoreAndRefocus(id)),
    });

  /**
   * Restores the page of row `id`, then puts focus on the row that took its
   * place, the one before, or the summary: never on the page body.
   */
  async function restoreAndRefocus(id: string): Promise<void> {
    const rows = [...list.children] as HTMLElement[];
    const at = rows.findIndex((li) => li.dataset.id === id);
    const next = (rows[at + 1] ?? rows[at - 1])?.dataset.id;
    await restore(id);
    const button =
      next === undefined
        ? undefined
        : list.querySelector<HTMLElement>(
            `[data-id="${CSS.escape(next)}"] button`,
          );
    announcer.textContent = 'Restored to the tree.';
    (button ?? summary).focus();
  }

  let drawn = '';

  function render(): void {
    const focused = list.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.focusKey
      : undefined;
    const entries = archiveEntries(
      shell.pages,
      shell.selectedProject,
      shell.archivedProjects,
    );
    count.textContent = entries.length > 0 ? String(entries.length) : '';
    summary.setAttribute(
      'aria-label',
      entries.length > 0
        ? `Archive, ${entries.length} ${entries.length === 1 ? 'page' : 'pages'}`
        : 'Archive, empty',
    );
    none.hidden = entries.length > 0;
    note.hidden = entries.length === 0;
    // Redrawn only when something it shows changed, so a press or a focus
    // on a button is never replaced under the user.
    const shown = JSON.stringify(
      entries.map((entry) => [
        entry.page.id,
        entry.page.title,
        archiveMeta(entry, projectName(entry)),
      ]),
    );
    if (shown === drawn) return;
    drawn = shown;
    list.replaceChildren(...entries.map(row));
    if (focused) {
      list
        .querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focused)}"]`)
        ?.focus();
    }
  }

  return {
    render,
    setConnected(next) {
      connected = next;
      for (const button of list.querySelectorAll('button')) {
        if (button.textContent === 'Restore') button.disabled = !next;
      }
    },
  };
}
