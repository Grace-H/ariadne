import { el } from '../../dom.ts';
import {
  createVirtualList,
  markPosition,
  type VirtualListOptions,
} from '../../virtual-list/virtual-list.ts';
/**
 * Makes `nodes` the children of `parent`, keeping the first that are
 * already in place, so a redraw doesn't move the one with the keyboard.
 */
export function setChildren(parent: HTMLElement, nodes: readonly Node[]) {
  const now = parent.childNodes;
  let same = 0;
  while (same < nodes.length && now[same] === nodes[same]) same += 1;
  if (same === nodes.length && now.length === nodes.length) return;
  while (parent.childNodes.length > same) parent.lastChild?.remove();
  parent.append(...nodes.slice(same));
}

/** A board column or list. Position each card within the whole collection,
 * even when a spacer stands in for most of it. */
export function cardRows<T>(
  options: Omit<VirtualListOptions<T>, 'spacer'> & {
    position?(item: T): boolean;
  },
) {
  let size = 0;
  const list = createVirtualList<T>({
    ...options,
    spacer: () => el('li'),
    render(item, index) {
      const node = options.render(item, index);
      return options.position?.(item) === false
        ? node
        : markPosition(node, index, size);
    },
  });
  return {
    ...list,
    setItems(rows: readonly T[]) {
      size = rows.length;
      list.setItems(rows);
    },
    update(rows: readonly T[]) {
      size = rows.length;
      list.update(rows);
    },
  };
}

/** Keep the same columns across draws, including their measured heights.
 * Attach all the sections before drawing rows so their widths and offsets
 * are known. A folded group keeps its header but releases its cards. */
export function cardSections<
  S extends { element: HTMLElement; list: HTMLElement },
>(dispose: (section: S) => void) {
  const kept = new Map<string, S>();
  const pending = new Map<S, () => void>();
  return {
    fill(
      key: string,
      create: () => S,
      folded: boolean,
      draw: (section: S) => void,
    ) {
      let section = kept.get(key);
      if (!section) {
        section = create();
        kept.set(key, section);
      }
      const current = section;
      current.element.dataset.folded = String(folded);
      current.list.hidden = folded;
      pending.set(current, () => draw(current));
      return current.element;
    },
    finish() {
      for (const [key, section] of kept) {
        if (!pending.has(section)) {
          dispose(section);
          kept.delete(key);
        }
      }
      for (const draw of pending.values()) draw();
      pending.clear();
    },
    get: (key: string) => kept.get(key),
    values: () => kept.values(),
  };
}
