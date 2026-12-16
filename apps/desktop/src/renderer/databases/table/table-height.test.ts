// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { DB, page, setup, SOUP, STEW } from './table-test-setup.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function watchResizes() {
  const callbacks = new Set<() => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      #callback: () => void;
      constructor(callback: () => void) {
        this.#callback = callback;
      }
      observe() {
        callbacks.add(this.#callback);
      }
      disconnect() {
        callbacks.delete(this.#callback);
      }
      unobserve() {}
    },
  );
  return async () => {
    for (const callback of [...callbacks]) callback();
    await new Promise(requestAnimationFrame);
  };
}

function longList(count: number) {
  const t = setup();
  for (let i = 0; i < count - 2; i++) {
    const id = crypto.randomUUID();
    t.values.set(id, {});
    t.shell.pages.push(
      page(id, 'A long title', { parentId: DB, position: i + 2 }),
    );
  }
  return t;
}

it('sizes table gaps by the median drawn row and samples again after reflow', async () => {
  const resize = watchResizes();
  const t = longList(300);
  await t.settle();
  const body = t.section.querySelector('tbody')!;
  const gap = () =>
    parseFloat(body.querySelector<HTMLElement>('.virtual-gap')!.style.height) /
    (300 - body.querySelectorAll('tr[data-id]').length);
  expect(gap()).toBe(40);
  const focused = t.cell(SOUP, 'title');
  focused.focus();
  let wrapped = 51;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.id === SOUP) return 40;
      if (this.dataset.id === STEW) return 180;
      return wrapped;
    },
  );
  await resize();
  expect(gap()).toBe(51);
  wrapped = 72;
  await resize();
  expect(gap()).toBe(72);
  expect(document.activeElement).toBe(focused);
});

it('keeps the scrolled place when a reflow resizes the gaps', async () => {
  const resize = watchResizes();
  const t = longList(300);
  await t.settle();
  const body = t.section.querySelector('tbody')!;
  // Scrolled 4000 px down: the list's top edge sits above the window.
  vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, -4000, 800, 12000),
  );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(72);
  await resize();
  const rows = [...body.querySelectorAll<HTMLElement>('tr[data-id]')];
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.length).toBeLessThan(100);
  // Rows stand where 72 px each puts them: 4000 px is about row 55.
  const above = parseFloat(
    body.querySelector<HTMLElement>('.virtual-gap')!.style.height,
  );
  expect(above).toBeGreaterThan(2000);
  expect(above % 72).toBe(0);
});
