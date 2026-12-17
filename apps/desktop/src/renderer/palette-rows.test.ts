// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaletteHit } from './palette-hits.ts';
import type { PaletteOptions } from './palette.ts';
import { renderResults } from './palette-rows.ts';

const hit = (id: string, kind: PaletteHit['kind'] = 'page'): PaletteHit => ({
  kind,
  id,
  title: id,
  snippet: '',
});

describe('pressing a result row', () => {
  const choose = vi.fn();
  const row = (index: number) =>
    document.getElementById(`palette-hit-${index}`)!;
  const mouse = (target: Element, type: string, button = 0) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, button }));

  beforeEach(() => {
    choose.mockClear();
    document.body.innerHTML = '<input id="i"><ul id="l"></ul>';
    const options = {
      list: document.getElementById('l'),
      input: document.getElementById('i'),
      pageIcon: () => '',
    } as unknown as PaletteOptions;
    renderResults(
      options,
      {
        hits: [hit('a'), hit('b', 'command')],
        active: 0,
        note: '',
        showAll: new Map(),
        pickTab: () => {},
        menu: () => {},
      },
      () => '',
      choose,
    );
  });

  it('chooses on release of the primary button, not on press', () => {
    mouse(row(1), 'mousedown');
    expect(choose).not.toHaveBeenCalled();
    mouse(row(1), 'mouseup');
    expect(choose).toHaveBeenCalledWith(1);
  });

  it.each([1, 2])('ignores button %i, commands included', (button) => {
    mouse(row(1), 'mousedown', button);
    mouse(row(1), 'mouseup', button);
    expect(choose).not.toHaveBeenCalled();
  });

  it('does nothing when the pointer leaves the row before release', () => {
    mouse(row(0), 'mousedown');
    mouse(row(0), 'mouseleave');
    mouse(row(0), 'mouseup');
    expect(choose).not.toHaveBeenCalled();
  });

  it('does nothing when the release is on another row', () => {
    mouse(row(0), 'mousedown');
    mouse(row(1), 'mouseup');
    expect(choose).not.toHaveBeenCalled();
  });

  it('keeps the box focused by cancelling the press default', () => {
    const down = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    row(0).dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });
});
