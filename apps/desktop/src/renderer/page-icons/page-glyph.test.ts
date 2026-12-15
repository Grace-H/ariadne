// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { pageGlyph } from './page-glyph.ts';

describe('pageGlyph', () => {
  it('shows the emoji when the page has one', () => {
    const mark = pageGlyph({ icon: '🎲', isDatabase: false });
    expect(mark.textContent).toBe('🎲');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows a quiet icon for a page, a database and a daily note', () => {
    const name = (mark: HTMLElement) => mark.querySelector('svg')?.dataset.icon;
    expect(name(pageGlyph({ icon: '', isDatabase: false }))).toBe('file');
    expect(name(pageGlyph({ icon: '', isDatabase: true }))).toBe('database');
    expect(name(pageGlyph({ icon: '', isDatabase: false }, true))).toBe(
      'today',
    );
  });
});
