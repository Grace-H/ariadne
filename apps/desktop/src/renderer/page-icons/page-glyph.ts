import type { Page } from '@ariadne/contracts';
import { el } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';

/** The quiet icon of a page that has no emoji of its own. */
function pageGlyphName(
  page: Pick<Page, 'isDatabase'>,
  daily: boolean,
): IconName {
  if (page.isDatabase) return 'database';
  return daily ? 'today' : 'file';
}

/**
 * The mark before a page's title in the sidebar: its emoji, else a quiet icon
 * for a page, a database or a daily note, so every row has one. Screen readers
 * skip it: the title already names the page.
 */
export function pageGlyph(
  page: Pick<Page, 'icon' | 'isDatabase'>,
  daily = false,
): HTMLElement {
  if (page.icon) {
    const mark = el('span', { className: 'page-icon', textContent: page.icon });
    mark.setAttribute('aria-hidden', 'true');
    return mark;
  }
  const mark = el('span', { className: 'page-glyph' });
  mark.append(icon(pageGlyphName(page, daily)));
  return mark;
}
