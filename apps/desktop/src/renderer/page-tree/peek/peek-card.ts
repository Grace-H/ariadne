import type { Page, PagePeek } from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { peekWords } from './peek-words.ts';

/** What the card shows while the page's peek is on its way, or when it failed. */
export type PeekState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; peek: PagePeek; working: string | undefined };

/** The room between the card and the row it describes. */
const GAP = 8;
/** The room the card keeps from the window's edges. */
const EDGE = 8;

/** The preview card (#1224): never focused, never in the tab order. */
export interface PeekCard {
  readonly element: HTMLElement;
  /** Draws page `page` in `state` beside `row`. */
  show(page: Page, state: PeekState, row: HTMLElement): void;
  hide(): void;
}

export function createPeekCard(): PeekCard {
  const element = el('div', { className: 'peek-card', id: 'peek-card' });
  element.setAttribute('role', 'tooltip');
  element.hidden = true;
  document.body.append(element);

  function place(row: HTMLElement): void {
    const aside = row.closest('aside')?.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    const { width, height } = element.getBoundingClientRect();
    const left = Math.min(
      (aside?.right ?? at.right) + GAP,
      window.innerWidth - width - EDGE,
    );
    const top = Math.min(at.top, window.innerHeight - height - EDGE);
    element.style.left = `${Math.max(EDGE, left)}px`;
    element.style.top = `${Math.max(EDGE, top)}px`;
  }

  return {
    element,
    show(page, state, row) {
      const title = el('div', {
        className: 'peek-title',
        textContent: `${page.icon ? page.icon + ' ' : ''}${page.title || 'Untitled'}`,
      });
      const body: HTMLElement[] = [title];
      if (state.kind === 'loading')
        body.push(el('p', { className: 'peek-note', textContent: 'Loading…' }));
      else if (state.kind === 'failed')
        body.push(
          el('p', {
            className: 'peek-note',
            textContent: 'Could not load a preview. Try again in a moment.',
          }),
        );
      else {
        const words = peekWords(state.peek);
        body.push(
          el('p', {
            className: words.empty ? 'peek-note' : 'peek-excerpt',
            textContent: words.excerpt,
          }),
        );
        if (state.working)
          body.push(
            el(
              'p',
              { className: 'peek-working' },
              el('span', { className: 'working-dot' }),
              state.working,
            ),
          );
        body.push(
          el('p', { className: 'peek-people', textContent: words.people }),
          el('p', { className: 'peek-counts', textContent: words.counts }),
        );
      }
      element.replaceChildren(...body);
      element.hidden = false;
      place(row);
    },
    hide() {
      element.hidden = true;
      element.replaceChildren();
    },
  };
}
