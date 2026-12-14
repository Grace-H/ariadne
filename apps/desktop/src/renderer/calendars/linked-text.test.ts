// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { linkedText, updateLinkedText } from './linked-text.ts';

const open = () => undefined;

function box(text: string): HTMLElement {
  const element = document.createElement('p');
  element.append(linkedText(text, open));
  document.body.replaceChildren(element);
  return element;
}

afterEach(() => document.body.replaceChildren());

describe('updateLinkedText', () => {
  it('keeps a focused link while words change before and after it', () => {
    const element = box('See https://example.com/a now');
    const link = element.querySelector('a')!;
    link.focus();
    updateLinkedText(element, 'Please see https://example.com/a today', open);
    expect(element.textContent).toBe('Please see https://example.com/a today');
    expect(element.querySelector('a')).toBe(link);
    expect(document.activeElement).toBe(link);
  });

  it('follows a changed link text', () => {
    const element = box('Go https://example.com/a');
    const link = element.querySelector('a')!;
    link.focus();
    updateLinkedText(element, 'Go https://example.com/a?x=1', open);
    expect(element.textContent).toBe('Go https://example.com/a?x=1');
  });

  it('replaces the box when the focused link is gone', () => {
    const element = box('Go https://example.com/a');
    const link = element.querySelector('a')!;
    link.focus();
    updateLinkedText(element, 'Go away', open);
    expect(element.textContent).toBe('Go away');
    expect(element.querySelector('a')).toBeNull();
  });
});
