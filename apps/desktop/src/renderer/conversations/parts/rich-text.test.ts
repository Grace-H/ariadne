// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { richText } from './rich-text.ts';

const TEXT = '```a\none\n```\n```b\ntwo\n```';

afterEach(() => {
  vi.useRealTimers();
});

describe('code blocks in a reply', () => {
  it('names each Copy button by its place among the blocks', () => {
    const root = richText(TEXT, vi.fn(), () => Promise.resolve(), 7);
    expect(
      [...root.querySelectorAll('button')].map((b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual(['Copy code block 1 of 2', 'Copy code block 2 of 2']);
  });

  it('has no Copy while the reply is still streaming', () => {
    const root = richText(TEXT, vi.fn(), undefined, 'live');
    expect(root.querySelectorAll('pre')).toHaveLength(2);
    expect(root.querySelectorAll('button')).toHaveLength(0);
  });

  it('says Copy again two seconds after Copied', async () => {
    vi.useFakeTimers();
    const root = richText(TEXT, vi.fn(), () => Promise.resolve(), 7);
    const copy = root.querySelector('button')!;
    copy.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(copy.textContent).toBe('Copied');
    await vi.advanceTimersByTimeAsync(2000);
    expect(copy.textContent).toBe('Copy');
  });
});
