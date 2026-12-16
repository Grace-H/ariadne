/**
 * Long names in the sidebar stay on one line, cut with an ellipsis (#1659).
 * When one is cut, pointing at its row shows the whole name as a tooltip,
 * the way the rail's project tiles do. Measured on hover, so it follows the
 * sidebar's width and a rename without a resize watcher.
 */

/** The one-line labels that cut long text with an ellipsis. */
const CUT_LABELS = [
  '.sidebar-project-name',
  '.nav-label',
  '.label',
  '.part-note',
  '.edit-name',
  '.edit-detail',
  '.section-name',
].join(', ');

/** What a label lies in that shows the tooltip: its row or button. */
const HOSTS = 'button, .row';

/** Keeps the tooltip this module set, so it never replaces a row's own. */
const OURS = 'cutTitle';

/** Whether `owner`'s tooltip is the one this module set, not the row's. */
function oursOn(owner: HTMLElement): boolean {
  return (
    owner.dataset[OURS] !== undefined && owner.title === owner.dataset[OURS]
  );
}

/** Whether `label` is cut: its text is wider than the room it has. */
function isCut(label: HTMLElement): boolean {
  return label.scrollWidth > label.clientWidth;
}

/**
 * Gives the row or label under the pointer the full text of its cut label
 * as a tooltip, and takes it away once the text fits again. A row with a
 * tooltip of its own (a folder's path) keeps it.
 */
export function showCutText(root: HTMLElement): void {
  root.addEventListener('pointerover', (event) => {
    if (!(event.target instanceof Element)) return;
    const host = event.target.closest<HTMLElement>(HOSTS);
    const label =
      event.target.closest<HTMLElement>(CUT_LABELS) ??
      host?.querySelector<HTMLElement>(CUT_LABELS);
    if (!label || !root.contains(label)) return;
    const owner =
      host && root.contains(host) && host.contains(label) ? host : label;
    if (owner.title && !oursOn(owner)) {
      delete owner.dataset[OURS];
      return;
    }
    const text = label.textContent.trim();
    if (text && isCut(label)) {
      owner.title = text;
      owner.dataset[OURS] = text;
    } else if (oursOn(owner)) {
      owner.removeAttribute('title');
      delete owner.dataset[OURS];
    }
  });
}
