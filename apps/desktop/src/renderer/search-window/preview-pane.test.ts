// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaletteHit } from '../palette-hits.ts';
import {
  createPreviewPane,
  PREVIEW_AFTER_MS,
  PREVIEW_KEY,
} from './preview-pane.ts';
import type { PreviewDoc } from './preview-text.ts';

const hit = (id: string, kind: PaletteHit['kind'] = 'page'): PaletteHit => ({
  kind,
  id,
  title: id,
  snippet: '',
});
const query = (words: string) => ({ words, filters: {} });

function memory(initial?: string) {
  const items = new Map<string, string>(
    initial ? [[PREVIEW_KEY, initial]] : [],
  );
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function setup(options: { on?: boolean; narrow?: boolean } = {}) {
  const root = document.createElement('div');
  const loads: string[] = [];
  const answers = new Map<string, (doc: PreviewDoc | undefined) => void>();
  const pane = createPreviewPane({
    root,
    keys: 'Ctrl',
    storage: memory(options.on ? 'true' : undefined),
    narrow: () => options.narrow ?? false,
    load: (wanted) => {
      loads.push(wanted.id);
      return new Promise((resolve) => answers.set(wanted.id, resolve));
    },
  });
  document.body.append(pane.element);
  const doc = (title: string, ...lines: string[]): PreviewDoc => ({
    title,
    meta: 'meta',
    lines,
  });
  return { root, pane, loads, answers, doc };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the preview pane', () => {
  it('is off until turned on, then remembers it', () => {
    const { pane, root } = setup();
    expect(pane.element.hidden).toBe(true);
    expect(root.dataset['preview']).toBe('off');
    pane.toggle();
    expect(pane.element.hidden).toBe(false);
    expect(root.dataset['preview']).toBe('on');
    expect(pane.button.getAttribute('aria-pressed')).toBe('true');
    // A new window of the app starts as the choice was left.
    const again = setup({ on: true });
    expect(again.pane.shown).toBe(true);
  });

  it('reads nothing while off', () => {
    const { pane, loads } = setup();
    pane.show(hit('a'), query('lantern'));
    vi.advanceTimersByTime(1000);
    expect(loads).toEqual([]);
  });

  it('never shows in a narrow window', () => {
    const { pane, loads } = setup({ on: true, narrow: true });
    expect(pane.shown).toBe(false);
    expect(pane.available).toBe(false);
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(1000);
    expect(loads).toEqual([]);
  });

  it('reads only a row that stays highlighted', () => {
    const { pane, loads } = setup({ on: true });
    for (let i = 0; i < 50; i += 1) {
      pane.show(hit(`row-${i}`), query('x'));
      vi.advanceTimersByTime(PREVIEW_AFTER_MS / 3);
    }
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    expect(loads).toEqual(['row-49']);
  });

  it('draws the answer with matches marked', async () => {
    const { pane, answers, doc } = setup({ on: true });
    pane.show(hit('a'), query('lantern'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    answers.get('a')?.(doc('Plan', 'Intro', 'The lantern glows'));
    await vi.advanceTimersByTimeAsync(0);
    expect(pane.element.querySelector('h3')?.textContent).toBe('Plan');
    expect(pane.element.querySelector('mark')?.textContent).toBe('lantern');
    expect(pane.element.querySelector('[data-first]')?.textContent).toBe(
      'The lantern glows',
    );
  });

  it('drops an answer for a row that is no longer highlighted', async () => {
    const { pane, answers, doc } = setup({ on: true });
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    pane.show(hit('b'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    answers.get('b')?.(doc('B', 'b'));
    answers.get('a')?.(doc('A', 'a'));
    await vi.advanceTimersByTimeAsync(0);
    expect(pane.element.querySelector('h3')?.textContent).toBe('B');
  });

  it('marks the same result again for new words without reading it', async () => {
    const { pane, answers, doc, loads } = setup({ on: true });
    pane.show(hit('a'), query('lan'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    answers.get('a')?.(doc('Plan', 'The lantern glows'));
    await vi.advanceTimersByTimeAsync(0);
    pane.show(hit('a'), query('glows'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    expect(loads).toEqual(['a']);
    expect(pane.element.querySelector('mark')?.textContent).toBe('glows');
  });

  it('says so when a result has no preview or is gone', async () => {
    const { pane, answers } = setup({ on: true });
    pane.show(hit('cmd', 'command'), query('x'));
    expect(pane.element.textContent).toContain('no preview');
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    answers.get('a')?.(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(pane.element.textContent).toContain('no longer there');
  });

  it('cancels what is loading when the window closes', async () => {
    const { pane, answers, doc } = setup({ on: true });
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    pane.close();
    answers.get('a')?.(doc('A', 'a'));
    await vi.advanceTimersByTimeAsync(0);
    expect(pane.element.querySelector('h3')).toBeNull();
  });

  it('keeps a read waiting when the same row is shown again', () => {
    const { pane, loads } = setup({ on: true });
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS - 50);
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    expect(loads).toEqual(['a']);
  });

  it('drops a read still on its way when another row is highlighted', async () => {
    const { pane, answers, doc } = setup({ on: true });
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    pane.show(hit('b'), query('x'));
    answers.get('a')?.(doc('A', 'a'));
    await vi.advanceTimersByTimeAsync(0);
    expect(pane.element.querySelector('h3')).toBeNull();
  });

  it('says it is loading and is not left busy', async () => {
    const { pane, answers, doc } = setup({ on: true });
    pane.show(hit('a'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    expect(pane.element.textContent).toContain('Loading');
    pane.show(hit('c', 'command'), query('x'));
    expect(pane.element.querySelector('[aria-busy]')).toBeNull();
    pane.show(hit('b'), query('x'));
    vi.advanceTimersByTime(PREVIEW_AFTER_MS);
    answers.get('b')?.(doc('B', 'b'));
    await vi.advanceTimersByTimeAsync(0);
    expect(pane.element.querySelector('[aria-busy]')).toBeNull();
  });
});
