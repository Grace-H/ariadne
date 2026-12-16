/**
 * Resizing the sidebar (#1225). Dragging its right edge sets the width
 * between 200 and 400 px, a double-click puts it back to the usual one, and
 * the edge is a keyboard separator: Left and Right move it by 10 px (Shift
 * for 50), Home and End go to the narrowest and widest, Enter resets. Each
 * project keeps its own width on the host, so other windows follow; All
 * projects keeps one in this computer's storage.
 */
import { SIDEBAR_WIDTH, type Project } from '@ariadne/contracts';
import type { Shell } from '../shell.ts';

/** Where the window remembers the width for All projects. */
export const SIDEBAR_WIDTH_KEY = 'ariadne:sidebar-width';

/** How long a run of key presses waits before the width is saved. */
const SAVE_AFTER_MS = 300;
const STEP = 10;
const BIG_STEP = 50;

export interface SidebarResizeOptions {
  /** The edge: a focusable separator inside the sidebar. */
  handle: HTMLElement;
  /** The sidebar, whose left edge a drag measures from. */
  sidebar: HTMLElement;
  /** The chosen project; undefined for all of them. */
  project(): Project | undefined;
  /** Saves `width` for `project`, or null to take it back to the usual. */
  save(project: Project, width: number | null): void;
  /** Where All projects' width is kept. Defaults to `localStorage`. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

export interface SidebarResize {
  /** Shows the width of the project chosen now. */
  render(): void;
  /** Puts the width back to the usual one. */
  reset(): void;
  /** Whether the width is not the usual one. */
  changed(): boolean;
}

const clampWidth = (width: number): number =>
  Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, Math.round(width)));

/** The width saved for what is chosen, or undefined for the usual one. */
function storedWidth(
  chosen: Project | undefined,
  storage: Pick<Storage, 'getItem'>,
): number | undefined {
  if (chosen) return chosen.sidebar?.width ?? undefined;
  const kept = Number(storage.getItem(SIDEBAR_WIDTH_KEY));
  return Number.isFinite(kept) && kept > 0 ? clampWidth(kept) : undefined;
}

export function createSidebarResize({
  handle,
  sidebar,
  project,
  save,
  storage = localStorage,
}: SidebarResizeOptions): SidebarResize {
  /** The width the sidebar has now, which a drag changes before it is saved. */
  let width: number = SIDEBAR_WIDTH.usual;
  /** The width a drag or a run of keys started from. */
  let from: number | undefined;
  /** What the move belongs to, so a switch of project mid-move saves to the right one. */
  let owner: ReturnType<SidebarResizeOptions['project']>;
  let dragging = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stored = () => storedWidth(project(), storage);

  function show(next: number): void {
    width = next;
    // Never more than 45% of the window, so a narrow one keeps its view.
    if (next === SIDEBAR_WIDTH.usual)
      document.body.style.removeProperty('--sidebar-width');
    else
      document.body.style.setProperty(
        '--sidebar-width',
        `min(${next}px, 45vw)`,
      );
    handle.setAttribute('aria-valuenow', String(next));
    handle.setAttribute('aria-valuetext', `${next} pixels`);
  }

  /** Keeps `next` for what is chosen. */
  function keep(next: number | null): void {
    const chosen = from === undefined ? project() : owner;
    if (chosen) save(chosen, next);
    else if (next === null) storage.removeItem(SIDEBAR_WIDTH_KEY);
    else storage.setItem(SIDEBAR_WIDTH_KEY, String(next));
  }

  /** Saves a width that moved since `from`, once. */
  function commit(): void {
    clearTimeout(timer);
    timer = undefined;
    if (from !== undefined && from !== width) keep(width);
    from = undefined;
  }

  function move(next: number): void {
    if (from === undefined) {
      from = width;
      owner = project();
    }
    show(clampWidth(next));
  }

  handle.setAttribute('aria-valuemin', String(SIDEBAR_WIDTH.min));
  handle.setAttribute('aria-valuemax', String(SIDEBAR_WIDTH.max));
  show(SIDEBAR_WIDTH.usual);

  function reset(): void {
    clearTimeout(timer);
    timer = undefined;
    from = undefined;
    show(SIDEBAR_WIDTH.usual);
    keep(null);
  }

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    dragging = true;
    from = width;
    owner = project();
    document.body.classList.add('sidebar-resizing');
  });
  handle.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    move(event.clientX - sidebar.getBoundingClientRect().left);
  });
  const endDrag = (cancel: boolean) => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('sidebar-resizing');
    if (cancel && from !== undefined) show(from);
    if (cancel) from = undefined;
    commit();
  };
  handle.addEventListener('pointerup', () => endDrag(false));
  handle.addEventListener('pointercancel', () => endDrag(true));
  handle.addEventListener('lostpointercapture', () => endDrag(false));
  handle.addEventListener('dblclick', reset);
  handle.addEventListener('blur', commit);
  handle.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && dragging) {
      event.preventDefault();
      endDrag(true);
      return;
    }
    const step = event.shiftKey ? BIG_STEP : STEP;
    const target: Record<string, () => void> = {
      ArrowLeft: () => move(width - step),
      ArrowRight: () => move(width + step),
      Home: () => move(SIDEBAR_WIDTH.min),
      End: () => move(SIDEBAR_WIDTH.max),
      Enter: reset,
    };
    const act = target[event.key];
    if (!act) return;
    event.preventDefault();
    act();
    // A run of presses is one save.
    if (event.key !== 'Enter') {
      clearTimeout(timer);
      timer = setTimeout(commit, SAVE_AFTER_MS);
    }
  });
  // Another window changed the width kept for All projects.
  window.addEventListener('storage', (event) => {
    if (event.key === SIDEBAR_WIDTH_KEY && !project() && !dragging)
      show(stored() ?? SIDEBAR_WIDTH.usual);
  });

  return {
    render() {
      // The width on screen is the user's own until their drag or keys end.
      if (dragging) return;
      // A move that was left when the chosen project changed is saved first.
      if (from !== undefined && owner?.id !== project()?.id) commit();
      if (from !== undefined) return;
      show(stored() ?? SIDEBAR_WIDTH.usual);
    },
    reset,
    changed: () => width !== SIDEBAR_WIDTH.usual,
  };
}

/** Adds Reset the sidebar's width to Ctrl+K, while the width is not the usual one. */
export function addResetCommand(
  shell: Pick<Shell, 'commands' | 'connected'>,
  resize: SidebarResize,
): void {
  shell.commands.add({
    id: 'sidebar.width.reset',
    title: 'Reset the sidebar’s width',
    keywords: ['resize', 'wider', 'narrower', 'size', 'default'],
    enabled: () => shell.connected && resize.changed(),
    run: () => resize.reset(),
  });
}
