import { el } from '../dom.ts';
import { firstMatchLine, markLine, type PreviewDoc } from './preview-text.ts';

/**
 * Draws `doc` in `body`, its title and meta first, then its lines with the
 * `terms` marked, scrolled to the first line that has one. Text goes in as
 * text, never as markup.
 */
export function drawPreview(
  body: HTMLElement,
  doc: PreviewDoc,
  terms: readonly string[],
): void {
  const first = firstMatchLine(doc.lines, terms);
  const rows = doc.lines.map((line, index) => {
    const row = el('p', { className: 'palette-preview-line' });
    if (line === '') row.classList.add('palette-preview-gap');
    for (const part of markLine(line, terms)) {
      if (part.match) row.append(el('mark', { textContent: part.text }));
      else row.append(part.text);
    }
    if (index === first) row.dataset['first'] = 'true';
    return row;
  });
  const head = el(
    'header',
    { className: 'palette-preview-head' },
    el('h3', { textContent: doc.title }),
    el('p', { textContent: doc.meta }),
  );
  body.replaceChildren(head, ...rows);
  body.scrollTop = 0;
  const target = body.querySelector<HTMLElement>('[data-first]');
  // Keep a line of context above the first match when it is not at the top.
  if (target && first > 0) {
    const above =
      target.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.scrollTop = Math.max(0, above - 48);
  }
}
