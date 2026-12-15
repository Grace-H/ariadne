import { foldedAbove } from '../tree.ts';
import type { TreeContext } from './context.ts';

/**
 * Keeps the tree's folds true to the pages: a page that was opened shows in
 * the tree, even from under a fold (but not the page restored at start,
 * which stays as the user left it), and pages that are gone are forgotten.
 * Call it before the rows are made.
 */
export function createFoldKeeper(ctx: TreeContext): () => void {
  const { shell } = ctx;
  /** The open page the tree last unfolded the way to. */
  let revealed: string | undefined;
  return () => {
    if (shell.current && shell.current.id !== revealed) {
      const first = revealed === undefined && !ctx.unfoldFirst;
      revealed = shell.current.id;
      if (!first)
        for (const id of foldedAbove(shell.pages, revealed, ctx.folds.ids))
          ctx.folds.set(id, false);
    }
    // Before the first list lands, no page is known: nothing is gone yet.
    if (shell.pages.length > 0) {
      const known = new Set(shell.pages.map((page) => page.id));
      ctx.folds.prune((id) => known.has(id));
    }
  };
}
