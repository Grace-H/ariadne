// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBrowserDom,
  foldTools,
  revealTools,
  wireToolbar,
} from './browser-dom.ts';

afterEach(() => document.body.replaceChildren());

function setUp() {
  const root = document.createElement('section');
  document.body.append(root);
  const dom = createBrowserDom(root);
  wireToolbar(dom, {
    act: vi.fn(),
    openTab: vi.fn(),
    active: () => undefined,
  });
  return dom;
}

describe('the toolbar in a narrow window', () => {
  it('keeps the secondary tools in one row the More button shows', () => {
    const dom = setUp();
    const row = dom.bar.querySelector('#browser-tools')!;
    for (const tool of [dom.reader, dom.clip, dom.downloads, dom.history]) {
      expect(row.contains(tool)).toBe(true);
    }
    // The address, its star and the page's zoom stay in the bar's own row.
    for (const kept of [dom.address, dom.star, dom.zoom, dom.back]) {
      expect(row.contains(kept)).toBe(false);
    }
    expect(dom.more.getAttribute('aria-label')).toBe('More tools');
    expect(dom.more.getAttribute('aria-controls')).toBe('browser-tools');
    expect(dom.more.getAttribute('aria-expanded')).toBe('false');
    expect(dom.bar.dataset.tools).toBe('closed');

    dom.more.click();
    expect(dom.bar.dataset.tools).toBe('open');
    expect(dom.more.getAttribute('aria-expanded')).toBe('true');
    dom.more.click();
    expect(dom.bar.dataset.tools).toBe('closed');
    expect(dom.more.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the row for a tool that something else opens', () => {
    const dom = setUp();
    revealTools(dom);
    expect(dom.bar.dataset.tools).toBe('open');
    expect(dom.more.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps tabs and the active tab’s actions apart', () => {
    const dom = setUp();
    expect(dom.strip.getAttribute('role')).toBe('tablist');
    expect(dom.strip.contains(dom.tabActions)).toBe(false);
    expect(dom.tabActions.getAttribute('aria-label')).toBe('Active tab');
  });

  it('moves Site into the tools row when narrow, and back when wide', () => {
    const dom = setUp();
    const group = dom.site.parentElement!;
    const row = dom.bar.querySelector('#browser-tools')!;
    expect(group.previousElementSibling).toBe(dom.reload);
    foldTools(dom, true);
    expect(row.firstElementChild).toBe(group);
    expect(dom.bar.hasAttribute('data-narrow')).toBe(true);
    dom.site.focus();
    foldTools(dom, false);
    expect(group.previousElementSibling).toBe(dom.reload);
    expect(dom.bar.hasAttribute('data-narrow')).toBe(false);
    expect(document.activeElement).toBe(dom.site);
  });
});
