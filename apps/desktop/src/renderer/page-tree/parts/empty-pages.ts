import type { LeftPage } from '../../page-sessions.ts';
import { trashPage } from '../trash-page.ts';
import type { TreeContext } from './context.ts';

const KEY = 'ariadne:fresh-pages';
/** How many made-here pages are remembered until they are filled or left. */
const MAX_KEPT = 50;

/** Empty untitled pages the person made here go to the trash when left. */
export interface EmptyPageSweep {
  /** The person made page `id` (New page, +): it is a candidate. */
  made(id: string): void;
  /** The open page was closed. */
  left(page: LeftPage): void;
}

/**
 * Clicking New page and then leaving without typing left an "Untitled" page
 * behind each time. A page the person made in this window, left empty and
 * untitled, goes to the trash with an Undo. Only pages made by New page and
 * + count: a page an agent made, a template's copy or a duplicate never
 * does, whatever it holds. The made pages are remembered across a restart,
 * since the last page open is restored at start.
 */
export function createEmptyPageSweep(
  ctx: TreeContext,
  { refresh }: { refresh(): Promise<void> },
): EmptyPageSweep {
  const { shell } = ctx;
  const fresh = new Set<string>(read());
  /** Ids this window dropped, so a merge with storage doesn't bring them back. */
  const gone = new Set<string>();

  function remember(): void {
    // Another window may have added ids since this one read them.
    for (const id of read()) if (!gone.has(id)) fresh.add(id);
    const ids = [...fresh].slice(-MAX_KEPT);
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {
      // Storage is full or off: the page just stays until the person tidies it.
    }
  }

  /** Still empty and untitled now: the person may have come back meanwhile. */
  function stillEmpty(id: string): boolean {
    const page = shell.pages.find((p) => p.id === id);
    if (!page || page.title || page.icon) return false;
    if (page.isDatabase || page.isTemplate) return false;
    if (shell.pendingRenames.get(id)) return false;
    if (shell.current?.id === id) return false;
    return !shell.pages.some((p) => p.parentId === id);
  }

  async function sweep(id: string): Promise<void> {
    if (!stillEmpty(id)) return;
    await trashPage(shell, id);
    gone.add(id);
    fresh.delete(id);
    remember();
    await refresh();
    shell.showNotice('Removed the empty untitled page you left.', {
      label: 'Undo',
      run: () =>
        shell.run(
          shell.api
            .call('pages.untrash', { id })
            .then(() => {
              gone.delete(id);
              fresh.add(id);
              remember();
            })
            .then(refresh),
        ),
    });
  }

  return {
    made(id) {
      gone.delete(id);
      fresh.add(id);
      remember();
    },
    left({ id, untitled, empty, removed }) {
      if (!fresh.has(id)) return;
      if (removed) {
        gone.add(id);
        fresh.delete(id);
        remember();
        return;
      }
      if (!untitled || !empty) {
        // It has words now: it is the person's page, whatever happens to it.
        gone.add(id);
        fresh.delete(id);
        remember();
        return;
      }
      // After the page has closed: `current` and the unsaved copy settle first.
      shell.run(Promise.resolve().then(() => sweep(id)));
    },
  };
}

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}
