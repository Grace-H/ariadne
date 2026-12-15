import { createFoldSet } from '../../fold-set.ts';
import { icon, setIcon } from '../../icons.ts';
import { $ } from '../../shell.ts';
import type { TreeContext } from './context.ts';

/**
 * The Pages heading: it folds the tree, and its + adds a page at the top
 * level. Each window keeps its own fold.
 */
export function createPagesHeading(
  ctx: TreeContext,
  {
    addPage,
    drawRows,
  }: {
    addPage(): void;
    /** Draws the tree's rows again, once it shows. */
    drawRows(): void;
  },
) {
  const folds = createFoldSet('ariadne:pages-folded');
  const fold = $<HTMLButtonElement>('#pages-fold');
  const add = $<HTMLButtonElement>('#pages-add');
  setIcon(add, 'plus', 'New page');
  const draw = () => {
    const folded = folds.has('pages');
    fold.setAttribute('aria-expanded', String(!folded));
    fold.replaceChildren(
      icon(folded ? 'chevronRight' : 'chevronDown'),
      'Pages',
    );
    ctx.tree.hidden = folded;
  };
  draw();
  fold.addEventListener('click', () => {
    folds.set('pages', !folds.has('pages'));
    draw();
    // Rows are measured and drawn for what is in view: draw them again.
    if (!ctx.tree.hidden) drawRows();
  });
  add.addEventListener('click', addPage);
  return {
    setConnected(connected: boolean) {
      add.disabled = !connected;
    },
  };
}
