/**
 * The one way the app draws a count (docs/design.md, Counts): a bright pill
 * when something waits on the user, a quiet number for open items, nothing
 * at zero. The count in words goes to screen readers as the host's
 * `aria-description`, and the breakdown to its tooltip.
 */
import { el } from './dom.ts';

/** What a count says. */
export interface Count {
  /** `waiting` things need the user (a bright pill), `open` ones are just there. */
  kind: 'waiting' | 'open';
  value: number;
  /** The count in words for screen readers, such as `3 things need you`. */
  words: string;
  /** Where it comes from, a line each, shown in the tooltip. */
  breakdown?: readonly string[];
}

export interface CountBadge {
  /** Shows `count`, or nothing for none or zero. */
  set(count: Count | undefined): void;
}

/** Most lines a tooltip's breakdown lists before it says how many more. */
const MAX_LINES = 6;

/** The number as drawn: 99+ keeps the pill narrow. */
export function countText(value: number): string {
  return value > 99 ? '99+' : String(value);
}

/** The breakdown's lines for a tooltip, cut after `MAX_LINES`. */
export function breakdownLines(lines: readonly string[]): string[] {
  if (lines.length <= MAX_LINES) return [...lines];
  const more = lines.length - (MAX_LINES - 1);
  return [...lines.slice(0, MAX_LINES - 1), `and ${more} more`];
}

/**
 * Adds a count to `host`, a row (`row`, at its end) or a rail button
 * (`corner`, on its corner). The host's name stays as it is: the tooltip
 * gets the breakdown after it, and loses it again at zero.
 */
export function createCountBadge(
  host: HTMLElement,
  variant: 'row' | 'corner',
): CountBadge {
  const badge = el('span', {
    className: `count count-${variant}`,
    hidden: true,
  });
  badge.setAttribute('aria-hidden', 'true');
  host.append(badge);
  /** What this badge added to the tooltip, so it can take it off again. */
  let added = '';

  function clearTip(): void {
    if (added && host.title.endsWith(added))
      host.title = host.title.slice(0, host.title.length - added.length);
    added = '';
  }

  return {
    set(count) {
      clearTip();
      if (!count || count.value <= 0) {
        badge.hidden = true;
        host.removeAttribute('aria-description');
        return;
      }
      badge.hidden = false;
      badge.textContent = countText(count.value);
      badge.classList.toggle('count-waiting', count.kind === 'waiting');
      badge.classList.toggle('count-open', count.kind === 'open');
      host.setAttribute('aria-description', count.words);
      const lines = breakdownLines(count.breakdown ?? []);
      // A row with no tooltip of its own gets the words as its first line.
      const text = [...(host.title ? [] : [count.words]), ...lines].join('\n');
      if (!text) return;
      added = `${host.title ? '\n' : ''}${text}`;
      host.title += added;
    },
  };
}
