// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHistoryMenu } from './site-menus.ts';

function setUp() {
  const toggle = document.createElement('button');
  const panel = document.createElement('div');
  panel.id = 'history';
  document.body.append(toggle, panel);
  let active = { id: 'studio', name: 'Studio' as string | undefined };
  const calls: { method: string; params: { profile: string } }[] = [];
  const call = vi.fn((method: string, params: { profile: string }) => {
    calls.push({ method, params });
    return Promise.resolve(
      method === 'browserHistory.clear' ? { removed: 1 } : [],
    );
  });
  const menu = createHistoryMenu({
    toggle,
    panel,
    api: { call } as never,
    open: vi.fn(),
    profile: () => active,
    onNotice: vi.fn(),
    onError: vi.fn(),
  });
  const clearAll = () =>
    [...panel.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Clear all history',
    ) ??
    [...panel.querySelectorAll('button')].find(
      (b) => b.dataset.armed === 'true',
    )!;
  return {
    toggle,
    panel,
    menu,
    calls,
    clearAll,
    switchTo: (id: string, name: string) => (active = { id, name }),
    clears: () => calls.filter((c) => c.method === 'browserHistory.clear'),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.replaceChildren();
});

describe('History menu Clear', () => {
  it('clears the profile it showed', async () => {
    const t = setUp();
    t.toggle.click();
    await flush();
    const button = t.clearAll();
    button.click();
    expect(button.getAttribute('aria-label')).toBe(
      'Confirm clearing all history of Studio',
    );
    button.click();
    await flush();
    expect(t.clears()).toEqual([
      {
        method: 'browserHistory.clear',
        params: { profile: 'studio', range: 'all' },
      },
    ]);
  });

  it('clears nothing when the profile changed after it armed, and shows the new one', async () => {
    const t = setUp();
    t.toggle.click();
    await flush();
    const button = t.clearAll();
    button.click();
    t.switchTo('personal', 'Personal');
    button.click();
    await flush();
    expect(t.clears()).toEqual([]);
    expect(t.panel.textContent).toContain('History · Personal');
    expect(
      t.calls.some(
        (c) =>
          c.method === 'browserHistory.list' && c.params.profile === 'personal',
      ),
    ).toBe(true);
  });

  it('disarms and follows the profile on sync', async () => {
    const t = setUp();
    t.toggle.click();
    await flush();
    const button = t.clearAll();
    button.click();
    t.switchTo('personal', 'Personal');
    t.menu.sync();
    await flush();
    expect(button.dataset.armed).toBe('false');
    expect(t.panel.textContent).toContain('History · Personal');
    // A fresh press only arms; it never clears on the one before.
    button.click();
    await flush();
    expect(t.clears()).toEqual([]);
  });

  it('names the profile it was loaded for while the list is loading', async () => {
    const t = setUp();
    t.toggle.click();
    t.switchTo('personal', 'Personal');
    t.menu.sync();
    await flush();
    const button = t.clearAll();
    button.click();
    button.click();
    await flush();
    expect(t.clears()[0]?.params.profile).toBe('personal');
  });
});
