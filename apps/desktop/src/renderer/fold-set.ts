/** Most folded ids kept, so the stored list never grows without end. */
const MAX_FOLDED = 5_000;

/** The ids of what is folded shut: pages in the tree, the sidebar's sections. */
export interface FoldSet {
  has(id: string): boolean;
  /** Folds or unfolds `id`; false when nothing changed. */
  set(id: string, folded: boolean): boolean;
  /** Forgets folded ids that `known` no longer says exist. */
  prune(known: (id: string) => boolean): void;
  /** The folded ids. */
  readonly ids: ReadonlySet<string>;
}

interface Stores {
  /** One per window: what this window folded, kept while it lives. */
  window: Pick<Storage, 'getItem' | 'setItem'>;
  /** Shared: what a window opened later starts from, also after a restart. */
  shared: Pick<Storage, 'getItem' | 'setItem'>;
}

function read(store: Stores['window'], key: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(store.getItem(key) ?? 'null');
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What is folded, per window: each window keeps its own folds, so folding a
 * page in one does not fold it in another. A window starts from what the
 * last change anywhere left (shared), so a relaunch finds the tree as it was.
 */
export function createFoldSet(
  key: string,
  stores: Stores = { window: sessionStorage, shared: localStorage },
): FoldSet {
  const folded = new Set(
    (read(stores.window, key) ?? read(stores.shared, key) ?? []).slice(
      -MAX_FOLDED,
    ),
  );
  const save = () => {
    const text = JSON.stringify([...folded].slice(-MAX_FOLDED));
    try {
      stores.window.setItem(key, text);
      stores.shared.setItem(key, text);
    } catch {
      // Storage full or refused: the folds stay for this session only.
    }
  };
  return {
    ids: folded,
    has: (id) => folded.has(id),
    set(id, value) {
      if (folded.has(id) === value) return false;
      if (value) folded.add(id);
      else folded.delete(id);
      save();
      return true;
    },
    prune(known) {
      let changed = false;
      for (const id of [...folded]) {
        if (!known(id)) {
          folded.delete(id);
          changed = true;
        }
      }
      if (changed) save();
    },
  };
}
