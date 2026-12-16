import { isTextField } from '../../dom.ts';

/**
 * Notes where the keyboard is inside `root` before a redraw and returns
 * what puts it back: on the control of the same focus key (`focusKey`
 * draws its row if a long list left it out), with a text field's caret
 * where it was, else on `fallback` when nothing took the focus.
 */
export function keepFocus(
  root: HTMLElement,
  focusKey: (key: string) => boolean,
  fallback: () => void,
): () => void {
  const active = document.activeElement as HTMLElement | null;
  const focus = root.contains(active) ? active?.dataset.focusKey : undefined;
  // Only text fields have a caret; a checkbox throws on setSelectionRange.
  const caret =
    isTextField(active) && active.selectionStart !== null
      ? [active.selectionStart, active.selectionEnd]
      : undefined;
  return () => {
    if (!focus) return;
    const target = focusKey(focus) ? document.activeElement : null;
    if (isTextField(target) && caret) {
      target.setSelectionRange(caret[0] ?? null, caret[1] ?? null);
    } else if (document.activeElement === document.body) fallback();
  };
}

/** The row may be virtual, or a range may put the same task on several days. */
export function focusTaskControl(
  root: HTMLElement,
  key: string,
  layouts: readonly { reveal(id: string): boolean }[],
  focusDate: (id: string) => boolean | undefined,
): boolean {
  const find = () =>
    root.querySelector<HTMLElement>(
      '[data-focus-key="' + CSS.escape(key) + '"]',
    );
  let target = find();
  if (!target) {
    // A row's copy in another label group (<id>~<group>:…) is its task's.
    const id = key.slice(0, key.indexOf(':')).split('~')[0] ?? '';
    if (key.endsWith(':open') && focusDate(id)) return true;
    if (layouts.some((layout) => layout.reveal(id))) target = find();
  }
  target?.focus();
  return target !== null && document.activeElement === target;
}
