import type { ListChange, Page } from '@ariadne/contracts';
import { refreshEditorLabel } from '@ariadne/editor';
import { anyProject } from '../../archived-projects.ts';
import { latestAnswer, type Asked } from '../../latest-answer.ts';
import { addsRows, followList, withRows } from '../../list-changes.ts';
import { LAST_PAGE_KEY } from '../../shell.ts';
import { withLocalTitle } from '../local-title.ts';
import { buildTree, pagesOf } from '../tree.ts';
import { DAILY_PARENT_TITLE } from '@ariadne/contracts';
import { applyTitleDrafts, rescueRemoved } from '../trash-rescue.ts';
import type { TreeContext } from './context.ts';

/** What changed when pages are shown again. */
interface PagesShown {
  /** Pages were made, restored or removed: daily notes may have too. */
  addedOrRemoved: boolean;
  /** The trash changed. */
  trash: boolean;
}

/** Listing the pages and following changes to them. */
export interface PageListing {
  refresh(): Promise<void>;
  /** Takes a `pages.changed` event: what a change did to the tree. */
  pagesChanged(change: ListChange<Page>): void;
  /** Says there are no pages, or none in the project shown. */
  showEmpty(): void;
  /** Opens the last page used if the sidebar shows it, else its first page. */
  openFirstShown(): Promise<void>;
}

export interface ListingDeps {
  /** Titles and icons still being changed here, kept over listed ones. */
  withPending(pages: Page[]): Page[];
  renderTree(): void;
  /** Lists the trash again. */
  refreshTrash(): Promise<void>;
  onPagesChanged(): void;
}

export function createPageListing(
  ctx: TreeContext,
  deps: ListingDeps,
): PageListing {
  const { shell } = ctx;
  /** Daily note lists asked for; an older one never replaces a newer one. */
  const dailyLists = latestAnswer();
  /** The `order` of the list shown. */
  let dailyShown = 0;
  /** The pages were listed once: changes apply to a whole list. */
  let pagesListed = false;

  async function refresh(): Promise<void> {
    let listed: Page[];
    let before: Asked;
    do {
      before = shell.renames.last();
      listed = await pageChanges.load(() => shell.api.call('pages.list'));
      // A rename landed while the list was on its way: it may be stale.
    } while (before.stale());
    pagesListed = true;
    await showPages(listed, { addedOrRemoved: true, trash: true });
  }

  /**
   * Applies what changes to the tree did (`pages.changed`), a burst at a
   * time: the pages they touched, or the whole list after a missed change.
   */
  const pageChanges = followList<Page>((taken) => {
    if (!shell.connected) return;
    if (taken.reload) {
      shell.run(refresh());
      return;
    }
    // Until the first list lands, it holds these changes.
    if (!pagesListed) return;
    const { rows } = taken;
    shell.run(
      showPages(withRows(shell.pages, rows), {
        addedOrRemoved: rows.removed.length > 0 || addsRows(shell.pages, rows),
        trash: taken.trash,
      }),
    );
  });

  async function listDailyNotes(): Promise<void> {
    const asked = dailyLists.ask();
    const notes = await shell.api.call('daily.list');
    // An older list that lands after a newer one must not replace it.
    if (asked.order > dailyShown) {
      dailyShown = asked.order;
      shell.dailyNotes = notes;
    }
  }

  /** The pages the app keeps, asked for again when pages come or go. */
  const keptLists = latestAnswer();
  async function listKept(): Promise<void> {
    const asked = keptLists.ask();
    // Failing leaves the last list: the tree must still draw.
    const ids = await shell.api.call('pages.kept').catch(() => undefined);
    if (ids && !asked.stale()) ctx.kept = new Set(ids);
  }

  /**
   * Shows `listed` as the pages, keeping titles and icons still being
   * changed here. Daily notes are pages, so they are listed again only when
   * pages were added or removed, and the trash only when it changed.
   */
  async function showPages(
    listed: readonly Page[],
    { addedOrRemoved, trash }: PagesShown,
  ): Promise<void> {
    shell.pages = deps.withPending(
      listed.map((page) => withLocalTitle(shell, page)),
    );
    if (addedOrRemoved) await Promise.all([listDailyNotes(), listKept()]);
    // Pages back from the trash get the title typed before they went.
    const titled = await applyTitleDrafts(shell, shell.pages);
    if (titled.length > 0) {
      shell.pages = shell.pages.map(
        (page) => titled.find((t) => t.id === page.id) ?? page,
      );
      shell.showNotice(
        titled.length === 1
          ? `Kept the title you typed: “${titled[0]?.title}”.`
          : `Kept the titles you typed on ${titled.length} restored pages.`,
      );
    }
    deps.renderTree();
    shell.renderDaily();
    deps.onPagesChanged();
    if (trash) shell.run(deps.refreshTrash());
    // Renamed elsewhere: show the new title unless one is being typed here.
    const shown = shell.pages.find((p) => p.id === shell.current?.id);
    if (shown && ctx.titleInput.value !== shown.title) {
      ctx.titleInput.value = shown.title;
      if (shell.current) refreshEditorLabel(shell.current.editor);
    }
    if (!shell.current && shell.opening === 0) {
      await openFirstShown();
    }
    // Trashed elsewhere: send the text, keep a typed title as a draft.
    await rescueRemoved(shell);
    showEmpty();
    // Pages that link here may have been renamed or deleted.
    if (shell.current) await shell.loadBacklinks();
  }

  /** A page this window was opened on (Open in new window), until used. */
  let asked = new URLSearchParams(location.hash.slice(1)).get('page');

  async function openFirstShown(): Promise<void> {
    if (asked !== null) {
      const id = asked;
      asked = null;
      // A reload keeps the address: it opens the page last used instead.
      history.replaceState(null, '', location.pathname);
      if (shell.pages.some((page) => page.id === id)) {
        ctx.unfoldFirst = true;
        // Not behind Home, which a new window may start on.
        shell.showPages(id);
        await shell.openPage(id);
        return;
      }
    }
    const shown = shownPages(ctx);
    const last = localStorage.getItem(LAST_PAGE_KEY);
    const first = buildTree(shown, projectOrder(ctx))[0]?.page.id;
    const id = shown.some((p) => p.id === last) ? last : first;
    if (id) await shell.openPage(id);
  }

  function showEmpty(): void {
    ctx.empty.hidden =
      shownPages(ctx).length > 0 || shell.current !== undefined;
    const project = anyProject(shell, shell.selectedProject);
    ctx.empty.textContent = project
      ? `No pages in ${project.name} yet. Choose “New page” to start.`
      : 'No pages yet. Choose “New page” to start.';
  }

  return {
    refresh,
    pagesChanged: (change) => pageChanges.add(change),
    showEmpty,
    openFirstShown,
  };
}

/**
 * The pages the tree lists: the chosen project's, or all in use, without the
 * pages the app keeps (Memory, Instructions), the daily notes, which have
 * their own places, and archived pages, which the Archive lists.
 */
export function shownPages({ shell, kept }: TreeContext): Page[] {
  const daily = new Set(shell.dailyNotes.map((note) => note.pageId));
  const hidden = (page: Page) =>
    kept.has(page.id) || daily.has(page.id) || page.archivedAt !== null;
  // The page the daily notes sit under goes with them, once it holds only them.
  const holders = new Set<string>();
  for (const page of shell.pages) {
    if (page.parentId !== null && !hidden(page)) holders.add(page.parentId);
  }
  return pagesOf(
    shell.pages,
    shell.selectedProject,
    shell.archivedProjects,
  ).filter(
    (page) =>
      !hidden(page) &&
      !(
        page.title === DAILY_PARENT_TITLE &&
        daily.size > 0 &&
        !holders.has(page.id) &&
        shell.pages.some((child) => child.parentId === page.id)
      ),
  );
}

/** Project ids in rail order, which top-level pages follow. */
export function projectOrder({ shell }: TreeContext): string[] {
  return shell.projects.map((project) => project.id);
}
