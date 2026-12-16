// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { showCutText } from './cut-text.ts';

/** Gives `label` a text `text` px wide in `room` px. */
function size(label: HTMLElement, text: number, room: number): void {
  Object.defineProperty(label, 'scrollWidth', {
    configurable: true,
    get: () => text,
  });
  Object.defineProperty(label, 'clientWidth', {
    configurable: true,
    get: () => room,
  });
}

const hover = (target: Element) =>
  target.dispatchEvent(new Event('pointerover', { bubbles: true }));

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;

describe('showCutText', () => {
  beforeEach(() => {
    document.body.innerHTML = `<aside id="sidebar">
      <button id="head"><span id="tile">H</span><span class="sidebar-project-name">HelloWorld Marketing</span></button>
      <button id="code" title="/home/a/repo"><span class="nav-label">repo</span></button>
      <div class="row" id="row"><span class="label">A long page title</span><button id="fold" title="Fold"></button></div>
    </aside>
    <button id="outside"><span class="nav-label">Outside</span></button>`;
    showCutText($('#sidebar'));
  });

  it('shows a cut name in full on its button, from the tile too', () => {
    size($('.sidebar-project-name'), 200, 80);
    hover($('#tile'));
    expect($('#head').title).toBe('HelloWorld Marketing');
  });

  it('gives a name that fits no tooltip, and takes it away once it fits', () => {
    const name = $('.sidebar-project-name');
    size(name, 60, 80);
    hover(name);
    expect($('#head').hasAttribute('title')).toBe(false);
    size(name, 200, 80);
    hover(name);
    expect($('#head').title).toBe('HelloWorld Marketing');
    size(name, 200, 240);
    hover(name);
    expect($('#head').hasAttribute('title')).toBe(false);
  });

  it('keeps a row’s own tooltip', () => {
    size($('#code .nav-label'), 200, 80);
    hover($('#code .nav-label'));
    expect($('#code').title).toBe('/home/a/repo');
  });

  it('puts the tooltip on a page row and leaves its buttons theirs', () => {
    size($('#row .label'), 200, 80);
    hover($('#row .label'));
    expect($('#row').title).toBe('A long page title');
    hover($('#fold'));
    expect($('#fold').title).toBe('Fold');
  });

  it('keeps a tooltip the app set after ours', () => {
    const name = $('.sidebar-project-name');
    size(name, 200, 80);
    hover(name);
    $('#head').title = 'Set by the app';
    size(name, 60, 80);
    hover(name);
    expect($('#head').title).toBe('Set by the app');
  });

  it('leaves labels outside the sidebar alone', () => {
    size($('#outside .nav-label'), 200, 80);
    hover($('#outside .nav-label'));
    expect($('#outside').hasAttribute('title')).toBe(false);
  });
});
