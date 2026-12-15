import type { RecentItem } from '@ariadne/contracts';
import { el } from './dom.ts';
import { icon } from './icons.ts';
import { subjectLine } from './mail/sender.ts';

/**
 * How lists of opened items (Favourites, Home's Jump back in) mark a
 * conversation, message or run before its title: with the icon of the place
 * that opens its view, and a name for screen readers.
 */
const KIND_MARKS = {
  conversation: { icon: 'chat', name: 'conversation' },
  mail: { icon: 'mail', name: 'mail' },
  run: { icon: 'agents', name: 'agent run' },
} as const;

/** The title an item shows when it has none of its own. */
export const untitledItem = (kind: RecentItem['kind']): string =>
  kind === 'mail' ? subjectLine('') : 'Untitled';

/**
 * Marks `button`, which opens an item of `kind`, with its kind: an icon
 * before its words and `, mail` after them for screen readers. Pages and
 * tasks need none.
 */
export function markKind(button: HTMLElement, kind: RecentItem['kind']): void {
  if (kind === 'page' || kind === 'task') return;
  const { icon: glyph, name } = KIND_MARKS[kind];
  button.prepend(el('span', { className: 'item-kind' }, icon(glyph)));
  button.append(
    el('span', { className: 'visually-hidden', textContent: `, ${name}` }),
  );
  button.title = `Open ${name}`;
}
