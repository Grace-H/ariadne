// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Appearance, DEFAULT_APPEARANCE } from '../../appearance.ts';
import { createPageFontChoice, familiesOf } from './page-font.ts';

const tick = () => new Promise((resolve) => setTimeout(resolve));

function setup(
  start: Appearance = DEFAULT_APPEARANCE,
  listFonts = vi.fn(async () => ['Arial', 'Calibri', 'Fira Sans']),
) {
  let now = start;
  const choose = vi.fn((change: Partial<Appearance>) => {
    now = { ...now, ...change };
    part.show(now);
  });
  const part = createPageFontChoice({ current: () => now, choose, listFonts });
  document.body.append(part.row);
  part.show(now);
  const button = (value: string) =>
    part.row.querySelector<HTMLButtonElement>(
      `#page-font-setting button[data-value="${value}"]`,
    )!;
  const pressed = () =>
    [...part.row.querySelectorAll<HTMLElement>('#page-font-setting button')]
      .filter((each) => each.getAttribute('aria-pressed') === 'true')
      .map((each) => each.dataset.value);
  const family = part.row.querySelector<HTMLElement>('#page-family-setting')!;
  const options = () =>
    [...document.querySelectorAll('[role="option"]')].map(
      (option) => option.textContent,
    );
  return { part, choose, listFonts, button, pressed, family, options };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('familiesOf', () => {
  it('lists each usable family once, in order', () => {
    expect(
      familiesOf([
        { family: 'calibri' },
        { family: 'Arial' },
        { family: 'Arial' },
        { family: 'Bad"Name' },
        { family: 'Bahnschrift' },
      ]),
    ).toEqual(['Arial', 'Bahnschrift', 'calibri']);
  });

  it('stops at 2,000 families', () => {
    const many = Array.from({ length: 2500 }, (_, i) => ({ family: `F${i}` }));
    expect(familiesOf(many)).toHaveLength(2000);
  });
});

describe('createPageFontChoice', () => {
  it('offers Sans, Serif, Mono and Installed, Sans first and chosen', () => {
    const { part, pressed, family } = setup();
    expect(
      [...part.row.querySelectorAll('#page-font-setting button')].map(
        (each) => each.textContent,
      ),
    ).toEqual(['Sans', 'Serif', 'Mono', 'Installed']);
    expect(pressed()).toEqual(['sans']);
    expect(family.hidden).toBe(true);
  });

  it('switches presets', () => {
    const { button, choose, pressed } = setup();
    button('mono').click();
    expect(choose).toHaveBeenLastCalledWith({ pageFont: 'mono' });
    expect(pressed()).toEqual(['mono']);
  });

  it('opens the list of installed fonts and uses the one picked', async () => {
    const { button, choose, family, options, listFonts, pressed } = setup();
    button('installed').click();
    expect(family.hidden).toBe(false);
    // Nothing chosen until a font is picked.
    expect(choose).not.toHaveBeenCalled();
    await tick();
    expect(listFonts).toHaveBeenCalledTimes(1);
    expect(options()).toEqual(['Arial', 'Calibri', 'Fira Sans']);
    [...document.querySelectorAll<HTMLElement>('[role="option"]')][2]!.click();
    expect(choose).toHaveBeenLastCalledWith({
      pageFont: 'installed',
      pageFamily: 'Fira Sans',
    });
    expect(pressed()).toEqual(['installed']);
    // Back to Sans and to Installed again returns to the same font.
    button('sans').click();
    button('installed').click();
    expect(choose).toHaveBeenLastCalledWith({
      pageFont: 'installed',
      pageFamily: 'Fira Sans',
    });
  });

  it('previews each face and filters by part of its name while loading', async () => {
    const { button, options, choose } = setup();
    button('installed').click();
    const filter = document.querySelector<HTMLInputElement>(
      'input[aria-label="Filter fonts"]',
    )!;
    expect(document.activeElement).toBe(filter);
    filter.value = 'IR';
    filter.dispatchEvent(new Event('input'));
    await tick();
    expect(options()).toEqual(['Fira Sans']);
    const option = document.querySelector<HTMLElement>('[role="option"]')!;
    expect(option.style.fontFamily).toContain('Fira Sans');
    expect(filter.getAttribute('aria-activedescendant')).toBe(option.id);
    filter.value = 'a';
    filter.dispatchEvent(new Event('input'));
    expect(options()).toEqual(['Arial', 'Calibri', 'Fira Sans']);
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(choose).toHaveBeenCalledWith({
      pageFont: 'installed',
      pageFamily: 'Calibri',
    });
    expect(document.activeElement?.id).toBe('page-family');
  });

  it('never picks a hidden result and clears the filter on dismissal', async () => {
    const { button, family, options, choose } = setup();
    button('installed').click();
    await tick();
    const filter = family.querySelector('input')!;
    filter.value = 'unknown';
    filter.dispatchEvent(new Event('input'));
    expect(options()).toEqual([]);
    expect(family.textContent).toContain('No matches');
    expect(filter.hasAttribute('aria-activedescendant')).toBe(false);
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(choose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('installed'));
    button('installed').click();
    expect(options()).toHaveLength(3);
  });

  it('matches composed text without changing the installed family name', async () => {
    const name = 'Cafe\u0301 Sans';
    const { button, family, options, choose } = setup(
      DEFAULT_APPEARANCE,
      vi.fn(async () => [name, 'Serif']),
    );
    button('installed').click();
    await tick();
    const filter = family.querySelector('input')!;
    filter.value = 'Café S';
    filter.dispatchEvent(new Event('input'));
    expect(options()).toEqual([name]);
    filter.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }),
    );
    expect(choose).not.toHaveBeenCalled();
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(choose).toHaveBeenCalledWith({
      pageFont: 'installed',
      pageFamily: name,
    });
  });

  it('keeps a chosen font that this computer lacks, and says so', async () => {
    const { part, options } = setup({
      ...DEFAULT_APPEARANCE,
      pageFont: 'installed',
      pageFamily: 'Gone Sans',
    });
    const picker = part.row.querySelector<HTMLButtonElement>('#page-family')!;
    expect(picker.textContent).toContain('Gone Sans');
    expect(picker.textContent).not.toContain('not installed');
    picker.click();
    await tick();
    expect(options()[0]).toBe('Gone Sans (not installed)');
    expect(picker.value).toBe('Gone Sans');
  });

  it('says when the fonts cannot be read, and tries again on the next press', async () => {
    const listFonts = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValue(['Arial']);
    const { part, button } = setup(DEFAULT_APPEARANCE, listFonts);
    button('installed').click();
    await tick();
    expect(part.row.textContent).toContain(
      "Couldn't read this computer's fonts.",
    );
    const picker = part.row.querySelector<HTMLButtonElement>('#page-family')!;
    picker.click();
    await tick();
    expect(listFonts).toHaveBeenCalledTimes(2);
    expect(part.row.textContent).not.toContain("Couldn't read");
  });

  it('says it is reading fonts while the list loads', async () => {
    let answer: (families: string[]) => void = () => undefined;
    const { part, button } = setup(
      DEFAULT_APPEARANCE,
      vi.fn(() => new Promise<string[]>((resolve) => (answer = resolve))),
    );
    button('installed').click();
    expect(part.row.textContent).toContain('Reading fonts…');
    // The open menu says so too, where the note below is covered.
    const status = () =>
      document.querySelector('.picker-filter [role="status"]')?.textContent;
    expect(status()).toBe('Reading fonts…');
    answer(['Arial']);
    await tick();
    expect(part.row.textContent).not.toContain('Reading fonts…');
    expect(status()).toBe('');
    expect(
      [...document.querySelectorAll('[role="option"]')].map(
        (o) => o.textContent,
      ),
    ).toEqual(['Arial']);
  });

  it('hides the font row again when closed without a font picked', async () => {
    const { part, button, family } = setup();
    button('installed').click();
    await tick();
    expect(family.hidden).toBe(false);
    part.row.querySelector<HTMLButtonElement>('#page-family')!.click();
    expect(family.hidden).toBe(true);
  });

  it('adds Ctrl+K commands for the other presets', () => {
    const { part } = setup();
    expect(part.commands().map((command) => command.title)).toEqual([
      'Write pages in Serif',
      'Write pages in Mono',
    ]);
  });
});
