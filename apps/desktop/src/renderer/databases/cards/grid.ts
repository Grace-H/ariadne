import type { CardSize } from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { createVirtualList } from '../../virtual-list/virtual-list.ts';
/*
 * The gallery (#909): cards in a grid, as many across as fit at the view's
 * card size, with their covers on top. It draws only the grid's rows in
 * view, and lays them out again when the width changes how many fit.
 */

/** A card's narrowest width at each size, and its whole height, cover included. */
const SIZES: Record<CardSize, { width: number; height: number }> = {
  small: { width: 180, height: 200 },
  medium: { width: 240, height: 250 },
  large: { width: 320, height: 320 },
};

/** The space between cards, as `.db-gallery-row` has it. */
const GAP = 12;

/** The room the gallery has for cards: its width less its padding. */
function roomOf(element: HTMLElement): number {
  const style = getComputedStyle(element);
  const padding =
    (parseFloat(style.paddingLeft) || 0) +
    (parseFloat(style.paddingRight) || 0);
  return element.clientWidth - padding;
}

/** How many cards of `width` fit across `room` pixels. */
const cardsAcross = (room: number, width: number): number =>
  Math.max(1, Math.floor((room + GAP) / (width + GAP)));

interface GridRow<T> {
  key: string;
  rows: readonly T[];
}

export function galleryGrid<T>(
  element: HTMLElement,
  options: {
    size(): CardSize;
    rowHeight?: number;
    key(row: T): string;
    render(row: T): HTMLElement;
    stamp?(row: T): string;
    inViewOnly?(): boolean;
    dragging?(): string | undefined;
  },
) {
  let rows: readonly T[] = [];
  let across = 1;
  /** Each card's grid row, by card key, for `reveal`. */
  let rowOf = new Map<string, string>();

  const list = createVirtualList<GridRow<T>>({
    container: element,
    key: (row) => row.key,
    render: (grid) => {
      const item = el('li', { className: 'db-gallery-row' });
      item.style.setProperty('--across', String(across));

      const cards = el('ul', { className: 'db-gallery-cards' });
      cards.append(...grid.rows.map((row) => options.render(row)));
      item.append(cards);
      return item;
    },
    spacer: () => el('li'),
    rowHeight: options.rowHeight ?? SIZES.medium.height + GAP,
    inViewOnly: () => options.inViewOnly?.() ?? false,
    keep: () => [rowOf.get(options.dragging?.() ?? '')],
    stamp: (grid) => {
      const cards = grid.rows.map((row) => options.stamp?.(row));
      return [across, ...cards].join('\n');
    },
  });

  function layOut(): void {
    const size = SIZES[options.size()];
    across = cardsAcross(roomOf(element), size.width);

    const grid: GridRow<T>[] = [];
    rowOf = new Map();
    for (let at = 0; at < rows.length; at += across) {
      const chunk = rows.slice(at, at + across);
      // Keyed by its first card and width, so a measured height holds.
      const key = `${across}:${chunk[0] ? options.key(chunk[0]) : at}`;
      for (const row of chunk) rowOf.set(options.key(row), key);
      grid.push({ key, rows: chunk });
    }
    if (options.stamp) list.update(grid);
    else list.setItems(grid);
  }

  let frame: number | undefined;
  const resized =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          // In the next frame: drawing in the callback would resize it again.
          frame ??= requestAnimationFrame(() => {
            frame = undefined;
            const size = SIZES[options.size()];
            if (cardsAcross(roomOf(element), size.width) !== across) layOut();
          });
        });
  resized?.observe(element);

  return {
    get across() {
      return across;
    },
    setItems(next: readonly T[]) {
      rows = next;
      layOut();
    },
    reveal(key: string) {
      const grid = rowOf.get(key);
      return grid === undefined ? undefined : list.reveal(grid);
    },
    dispose() {
      list.dispose();
      resized?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    },
  };
}
