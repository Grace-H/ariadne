/**
 * What the pieces of the tool bar share (#1217): the elements they work on,
 * the order as last placed, and small reads of the buttons.
 */
import type { Project } from '@ariadne/contracts';

/** The elements of the bar: ⋯ sits in `root`, the menu it opens is `more`. */
export interface ToolBarDom {
  /** The bar (`role="toolbar"`), which also holds the rows views add. */
  root: HTMLElement;
  /** The menu behind ⋯, a sibling of the bar. */
  more: HTMLElement;
  moreButton: HTMLButtonElement;
  /** A polite line for screen readers: what a key moved. */
  status: HTMLElement;
}

/** The views as last placed: the order, for drops and key moves. */
export interface Placed {
  project: Project | undefined;
  ordered: string[];
}

/** What a drag of a tool bar button carries: the view's id. */
export const VIEW_DRAG_TYPE = 'application/x-ariadne-view';

/** The view's id on the button `target` is in, kept in `data-tool`. */
export const viewOf = (target: EventTarget | null): string | undefined =>
  target instanceof Element
    ? target.closest<HTMLElement>('[data-tool]')?.dataset['tool']
    : undefined;

const isButton = (node: Element): node is HTMLButtonElement =>
  node instanceof HTMLButtonElement;

/** The buttons on the bar, ⋯ too, that can take the keys. */
export const barStops = ({ root }: ToolBarDom): HTMLButtonElement[] =>
  [...root.children].filter(isButton).filter((b) => !b.hidden && !b.disabled);

/** The views in the menu behind ⋯ that can take the keys. */
export const menuStops = ({ more }: ToolBarDom): HTMLButtonElement[] =>
  [...more.children].filter(isButton).filter((b) => !b.disabled);

/** Whether `parent` holds exactly `wanted`, in that order. */
export const inOrder = (parent: HTMLElement, wanted: readonly HTMLElement[]) =>
  wanted.length === parent.children.length &&
  wanted.every((node, index) => parent.children[index] === node);

/** Whether the drag in `event` carries a view. */
export const carriesView = (event: DragEvent): boolean =>
  event.dataTransfer?.types.includes(VIEW_DRAG_TYPE) ?? false;
