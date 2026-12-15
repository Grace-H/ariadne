import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A click target is at least 24 CSS pixels each way (WCAG 2.5.8), so a
// slip beside New page doesn't make a blank page. Codex review W09, #1486.
const css = readFileSync(
  join(import.meta.dirname, 'sidebar.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function body(selector: string): string {
  const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
    ([, found = '']) => found.trim() === selector,
  );
  if (!rule) throw new Error(`no rule for ${selector}`);
  return rule[2] ?? '';
}

describe('sidebar click targets', () => {
  it('keeps the template menu button at least 24 px wide and high', () => {
    const rule = body('#new-from-template');
    expect(rule).toMatch(/min-width:\s*var\(--control-height-sm\)/);
    expect(rule).toMatch(/min-height:\s*var\(--control-height-sm\)/);
  });

  it('keeps a recent-page shortcut at least 24 px high', () => {
    expect(body('.shortcut-open')).toMatch(
      /min-height:\s*var\(--control-height-sm\)/,
    );
  });

  it('keeps the favourite star button at least 24 px each way', () => {
    const rule = body('.shortcut button.icon');
    expect(rule).toMatch(/min-width:\s*var\(--control-height-sm\)/);
    expect(rule).toMatch(/min-height:\s*var\(--control-height-sm\)/);
  });
});
