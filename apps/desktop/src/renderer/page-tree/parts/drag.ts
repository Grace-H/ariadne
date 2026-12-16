import { dropZone, headingTarget, moveTarget } from '../tree.ts';
import type { PageActions, TreeContext } from './context.ts';

/** Trees whose drag already ends from the document too. */
const watched = new WeakSet<TreeContext>();

/**
 * Lets `row` (the page `id`) be dragged, and take drops before, inside or
 * after it; the row shows where a drop would land in `data-drop` (a line
 * between rows, a wash for inside). A drop that would change nothing shows
 * no mark. Esc cancels the drag.
 */
export function wireDrag(
  ctx: TreeContext,
  row: HTMLElement,
  id: string,
  { movePage }: Pick<PageActions, 'movePage'>,
): void {
  const { shell } = ctx;
  endFromDocument(ctx);
  row.addEventListener('dragstart', (event) => {
    ctx.dragged = id;
    row.parentElement?.setAttribute('data-dragging', '');
    event.dataTransfer?.setData('text/plain', id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  });
  row.addEventListener('dragend', () => endDrag(ctx));
  row.addEventListener('dragover', (event) => {
    if (!ctx.dragged) return;
    const zone = zoneOf(event, row);
    if (!moveTarget(shell.pages, ctx.dragged, id, zone)) return;
    event.preventDefault();
    clearDropMarks(ctx.tree);
    row.dataset.drop = zone;
  });
  row.addEventListener('dragleave', () => delete row.dataset.drop);
  row.addEventListener('drop', (event) => {
    event.preventDefault();
    const source = ctx.dragged;
    endDrag(ctx);
    if (!source) return;
    const target = moveTarget(shell.pages, source, id, zoneOf(event, row));
    if (target) shell.run(movePage(source, target));
  });
}

/**
 * Lets the Pages heading take a dropped page: it goes to the end of the top
 * level (of the project shown, else its own).
 */
export function wireHeadingDrop(
  ctx: TreeContext,
  heading: HTMLElement,
  { movePage }: Pick<PageActions, 'movePage'>,
): void {
  const { shell } = ctx;
  const projectOf = (source: string) =>
    shell.selectedProject ??
    shell.pages.find((p) => p.id === source)?.projectId ??
    null;
  heading.addEventListener('dragover', (event) => {
    const source = ctx.dragged;
    if (!source || !headingTarget(shell.pages, source, projectOf(source)))
      return;
    event.preventDefault();
    heading.dataset.drop = 'inside';
  });
  heading.addEventListener('dragleave', () => delete heading.dataset.drop);
  heading.addEventListener('drop', (event) => {
    event.preventDefault();
    const source = ctx.dragged;
    endDrag(ctx);
    if (!source) return;
    const target = headingTarget(shell.pages, source, projectOf(source));
    if (target) shell.run(movePage(source, target));
  });
}

/**
 * A row that scrolled out of the drawn rows never sends its own `dragend`,
 * so the document ends the drag too (a cancelled or dropped drag).
 */
function endFromDocument(ctx: TreeContext): void {
  if (watched.has(ctx)) return;
  watched.add(ctx);
  document.addEventListener('dragend', () => endDrag(ctx));
}

function endDrag(ctx: TreeContext): void {
  ctx.dragged = undefined;
  clearDropMarks(ctx.tree);
  for (const el of ctx.tree.querySelectorAll('[data-dragging]')) {
    el.removeAttribute('data-dragging');
  }
  for (const el of document.querySelectorAll<HTMLElement>(
    '.section-head[data-drop]',
  )) {
    delete el.dataset.drop;
  }
}

function zoneOf(event: DragEvent, row: HTMLElement) {
  const box = row.getBoundingClientRect();
  return dropZone((event.clientY - box.top) / box.height);
}

function clearDropMarks(tree: HTMLElement): void {
  for (const row of tree.querySelectorAll<HTMLElement>('[data-drop]')) {
    delete row.dataset.drop;
  }
}
