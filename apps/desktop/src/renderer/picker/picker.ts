import { makeCombobox } from '../combobox/combobox.ts';
import { el } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import {
  edge,
  matchTyped,
  stepFrom,
  TYPEAHEAD_MS,
  type PickerChoice,
} from './choices.ts';
import { removeAfterFade } from '../motion.ts';
import { placeMenu } from './place.ts';

const TAG = 'ariadne-picker';
/** How far Page Up and Page Down move. */
const PAGE = 10;
let lists = 0;

export interface PickerOptions {
  /** Classes for the button, after `picker`: `field`, `small`, a view's own. */
  readonly className?: string;
  readonly choices?: readonly PickerChoice[];
  readonly value?: string;
  /** Its accessible name, when no label names it. */
  readonly label?: string;
  /** What the button shows while no choice is picked. */
  readonly placeholder?: string;
  /** Focus a filter above the options instead of using typeahead. */
  readonly filterLabel?: string;
  /**
   * Shows only the chosen choice's icon, its words kept for screen readers
   * (a task's status circle). The choices need icons.
   */
  readonly iconOnly?: boolean;
  /**
   * Letters typed on the closed button go on to the view (its own keys)
   * instead of jumping to a choice; `data-letters="off"` says so.
   */
  readonly letters?: false;
  /** What Space does on the closed button, in place of opening the menu. */
  readonly onSpace?: () => void;
}

/**
 * The app's own dropdown (docs/design.md, Picker): a button that shows the
 * value and opens a menu of the choices, in place of a native `<select>`.
 * It reads like one to the code around it: `value` gets and sets the choice
 * (a value that isn't one picks nothing, as `''`), `disabled` works, and
 * picking another choice fires `change`. Its menu closing fires `close`, so a
 * view that held a redraw while it was open can draw then. Screen readers meet a select-only
 * combobox: the focus stays on the button and the menu is a listbox it
 * points into. With a filter, the field takes focus and points into the
 * same listbox until it closes.
 */
export class Picker extends HTMLButtonElement {
  #choices: readonly PickerChoice[] = [];
  #shown: readonly PickerChoice[] = [];
  #filterLabel: string | undefined;
  #filter:
    | { input: HTMLInputElement; status: HTMLElement; popup: HTMLElement }
    | undefined;

  #value = '';
  #list: HTMLElement | undefined;
  /** The open menu's options, by choice. */
  #items: HTMLElement[] = [];
  #active = -1;
  /** The value of the choice the keys are on, kept through new choices. */
  #activeValue: string | undefined;
  #placeholder = '';
  /** A line in the open filtered menu, such as "Reading fonts…". */
  #note = '';
  #letters = true;
  #onSpace: (() => void) | undefined;
  /** The chosen choice's icon on the button, if it has one. */
  #glyph: SVGSVGElement | undefined;
  #typed = '';
  #typedAt = 0;
  readonly #listId = `picker-list-${++lists}`;
  readonly #text = el('span', { className: 'picker-text' });
  /** Closes on a press outside the button, its labels and its menu. */
  readonly #pressOutside = (event: Event) => {
    const target = event.target;
    const inside = [
      this,
      ...this.labels,
      this.#filter?.popup ?? this.#list,
    ].some((node) => target instanceof Node && node?.contains(target));
    if (!inside) this.close();
  };
  /**
   * Closes when what holds the button scrolls, so the menu never floats
   * away from it; a transcript scrolling elsewhere leaves it open.
   */
  readonly #scrolled = (event: Event) => {
    const target = event.target;
    if (
      target === document ||
      (target instanceof Node && target.contains(this))
    )
      this.close();
  };
  readonly #resized = () => this.close();

  static readonly observedAttributes = ['disabled'];

  /** A picker with `options` set; see the class. */
  static create(options: PickerOptions = {}): Picker {
    const picker = new Picker();
    picker.type = 'button';
    picker.className = `picker${options.iconOnly ? ' icon-only' : ''}${options.className ? ` ${options.className}` : ''}`;
    picker.setAttribute('role', 'combobox');
    picker.setAttribute('aria-haspopup', 'listbox');
    if (options.label) picker.setAttribute('aria-label', options.label);
    picker.setAttribute('aria-expanded', 'false');
    picker.append(picker.#text, icon('chevronDown'));
    picker.addEventListener('click', () => {
      if (picker.open) picker.close();
      else picker.#show();
    });
    picker.addEventListener('keydown', (event) => picker.#key(event));
    // Space clicks a button when it is let go; the keydown already acted.
    picker.addEventListener('keyup', (event) => {
      if (event.key === ' ') event.preventDefault();
    });
    picker.#filterLabel = options.filterLabel;
    // Keep the filter focused until the button's click closes the menu.
    if (options.filterLabel)
      picker.addEventListener('mousedown', (event) => {
        if (picker.open) event.preventDefault();
      });
    picker.addEventListener('focusout', (event) => {
      if (event.relatedTarget !== picker.#filter?.input) picker.close();
    });
    picker.#placeholder = options.placeholder ?? '';
    if (options.iconOnly) picker.#text.classList.add('visually-hidden');
    picker.#onSpace = options.onSpace;
    if (options.letters === false) {
      picker.#letters = false;
      picker.dataset.letters = 'off';
    }
    picker.setChoices(options.choices ?? []);
    if (options.value !== undefined) picker.value = options.value;
    return picker;
  }

  /** The choices, in order. */
  get choices(): readonly PickerChoice[] {
    return this.#choices;
  }

  /**
   * Replaces the choices. The value stays when it is still one; otherwise
   * the first pickable choice is picked, as a `<select>` does.
   */
  setChoices(choices: readonly PickerChoice[]): void {
    this.#choices = choices;
    if (!choices.some((choice) => choice.value === this.#value)) {
      this.#value = choices[edge(choices, 1)]?.value ?? '';
    }
    this.#draw();
  }

  /**
   * Says what is going on in a filtered menu's status line, also while the
   * menu is open (fonts still loading, a read that failed). `''` clears it.
   */
  setNote(note: string): void {
    this.#note = note;
    if (this.#list) this.#refresh();
  }

  override get value(): string {
    return this.#value;
  }

  override set value(value: string) {
    const next = this.#choices.some((choice) => choice.value === value)
      ? value
      : '';
    // The same value again leaves an open menu where the keys are.
    if (next === this.#value) return;
    this.#value = next;
    this.#draw();
  }

  /** Whether the menu is open. */
  get open(): boolean {
    return this.#list !== undefined;
  }

  /** Closes the menu, if open, without picking. */
  close(): void {
    const list = this.#list;
    if (!list) return;
    this.#list = undefined;
    if (this.#filter && document.activeElement === this.#filter.input)
      this.focus({ preventScroll: true });
    removeAfterFade(this.#filter?.popup ?? list);
    this.#filter = undefined;
    this.#items = [];
    this.#shown = [];
    this.setAttribute('aria-expanded', 'false');
    this.removeAttribute('aria-controls');
    this.removeAttribute('aria-activedescendant');
    document.removeEventListener('pointerdown', this.#pressOutside, true);
    document.removeEventListener('scroll', this.#scrolled, true);
    window.removeEventListener('resize', this.#resized);
    this.dispatchEvent(new Event('close'));
  }

  // Turned off while open (an answer starts), the menu closes, as a
  // select's does.
  attributeChangedCallback(): void {
    if (this.disabled) this.close();
  }

  // A redraw that takes the button out takes its menu with it.
  disconnectedCallback(): void {
    this.close();
  }

  get #index(): number {
    return this.#choices.findIndex((choice) => choice.value === this.#value);
  }

  #draw(): void {
    const choice = this.#choices[this.#index];
    this.#text.textContent = choice?.shown ?? choice?.text ?? this.#placeholder;
    if (
      this.#glyph?.dataset.icon !== choice?.icon ||
      this.#glyph?.dataset.color !== choice?.color
    ) {
      this.#glyph?.remove();
      this.#glyph = choice?.icon
        ? choiceIcon(choice.icon, choice.color)
        : undefined;
      if (this.#glyph) this.prepend(this.#glyph);
    }
    this.#refresh();
  }

  #refresh(at?: number): void {
    const list = this.#list;
    if (!list) return;
    const query = this.#filter?.input.value.trim().normalize().toLowerCase();
    this.#shown = query
      ? this.#choices.filter((choice) =>
          choice.text.normalize().toLowerCase().includes(query),
        )
      : this.#choices;
    this.#fill(list);
    if (this.#filter) {
      this.#filter.status.textContent =
        query && !this.#shown.length && this.#choices.length
          ? 'No matches'
          : this.#note;
    }
    this.#place(this.#filter?.popup ?? list);
    const kept = this.#shown.findIndex(
      (choice) => choice.value === this.#activeValue && !choice.disabled,
    );
    const current = this.#shown.findIndex(
      (choice) => choice.value === this.#value,
    );
    this.#activate(
      at ??
        (kept !== -1 ? kept : current === -1 ? edge(this.#shown, 1) : current),
    );
  }

  #filteredMenu(
    list: HTMLElement,
    label: string,
    initial: string,
  ): HTMLElement {
    const input = el('input', {
      className: 'field',
      placeholder: label,
      value: initial,
      maxLength: 100,
      autocomplete: 'off',
      spellcheck: false,
    });
    input.setAttribute('aria-label', label);
    makeCombobox(input, list.id, true);

    input.addEventListener('input', () => {
      this.#activeValue = undefined;
      this.#refresh();
    });
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || [' ', 'Home', 'End'].includes(event.key)) return;
      if (this.#keyOpen(event)) event.preventDefault();
    });
    input.addEventListener('blur', () => this.close());
    const status = el('div', { className: 'picker-empty' });
    status.setAttribute('role', 'status');
    const popup = el(
      'div',
      { className: 'menu picker-list picker-filter' },
      input,
      status,
      list,
    );
    // Pressing the popup's padding, status line or scrollbar must not blur
    // the filter, which would close the menu.
    popup.addEventListener('mousedown', (event) => {
      if (event.target !== input) event.preventDefault();
    });
    this.#filter = { input, status, popup };
    return popup;
  }

  #show(at?: number, initial = ''): void {
    if (this.disabled || this.open) return;
    const list = el('div', { id: this.#listId, className: 'menu picker-list' });
    const popup = this.#filterLabel
      ? this.#filteredMenu(list, this.#filterLabel, initial)
      : list;
    if (popup !== list) list.classList.remove('menu');
    list.setAttribute('role', 'listbox');
    list.tabIndex = -1;
    this.#name(list);
    popup.popover = 'manual';
    // The focus stays on the button while the mouse picks.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    this.#list = list;
    this.#activeValue = undefined;
    // Beside the button, so it stays in the button's landmark and dialog,
    // but outside any label around it, whose clicks would reach the button.
    (this.closest('label') ?? this).after(popup);
    popup.showPopover();
    this.setAttribute('aria-expanded', 'true');
    this.setAttribute('aria-controls', list.id);
    this.#refresh(at);
    this.#filter?.input.focus({ preventScroll: true });
    document.addEventListener('pointerdown', this.#pressOutside, true);
    document.addEventListener('scroll', this.#scrolled, true);
    window.addEventListener('resize', this.#resized);
  }

  /** Names the menu like the button: its `aria-label`, or its label. */
  #name(list: HTMLElement): void {
    const name = this.getAttribute('aria-label');
    const label = this.labels[0];
    if (name) list.setAttribute('aria-label', name);
    else if (label) {
      label.id ||= `${this.#listId}-label`;
      list.setAttribute('aria-labelledby', label.id);
    }
  }

  /**
   * Draws the choices into `list`. Choices that name a `group` sit under
   * its heading, in a `group` named by it, as an `<optgroup>`'s would.
   */
  #fill(list: HTMLElement): void {
    this.#items = this.#shown.map((choice, index) =>
      this.#option(choice, `${list.id}-${index}`, index),
    );
    const children: HTMLElement[] = [];
    let group: { name: string; element: HTMLElement } | undefined;
    for (const [index, item] of this.#items.entries()) {
      const name = this.#shown[index]?.group;
      if (name !== group?.name) {
        group = name === undefined ? undefined : this.#group(name, item.id);
        if (group) children.push(group.element);
      }
      if (group) group.element.append(item);
      else children.push(item);
    }
    list.replaceChildren(...children);
  }

  #group(name: string, firstId: string) {
    const heading = el('div', {
      id: `${firstId}-group`,
      className: 'menu-group',
      textContent: name,
    });
    const element = el('div', {}, heading);
    element.setAttribute('role', 'group');
    element.setAttribute('aria-labelledby', heading.id);
    return { name, element };
  }

  #option(choice: PickerChoice, id: string, index: number): HTMLElement {
    const item = el('div', { id, className: 'menu-item picker-option' });
    item.setAttribute('role', 'option');
    if (choice.fontFamily) item.style.fontFamily = choice.fontFamily;
    item.setAttribute('aria-selected', String(index === this.#active));
    if (choice.value === this.#value) item.dataset.current = 'true';
    if (choice.disabled) item.setAttribute('aria-disabled', 'true');
    if (choice.title) item.title = choice.title;
    item.append(
      icon('check'),
      ...(choice.icon ? [choiceIcon(choice.icon, choice.color)] : []),
      el('span', { className: 'picker-text', textContent: choice.text }),
    );
    item.addEventListener('click', () => this.#pick(index));
    item.addEventListener('pointermove', () => {
      if (!choice.disabled && index !== this.#active) this.#activate(index);
    });
    return item;
  }

  #place(list: HTMLElement): void {
    const anchor = this.getBoundingClientRect();
    // When the filter clears, measure the full list again before choosing
    // which side of the button has room.
    list.style.maxHeight = '';
    list.style.minWidth = `${anchor.width}px`;
    const { left, top, maxHeight } = placeMenu(
      anchor,
      { width: list.offsetWidth, height: list.scrollHeight },
      { width: innerWidth, height: innerHeight },
    );
    list.style.left = `${left}px`;
    list.style.top = `${top}px`;
    list.style.maxHeight = `${maxHeight}px`;
  }

  #activate(index: number): void {
    if (!this.#list) return;
    const control = this.#filter?.input ?? this;
    this.#items[this.#active]?.setAttribute('aria-selected', 'false');
    this.#active = index;
    this.#activeValue = this.#shown[index]?.value;
    const item = this.#items[index];
    if (!item) {
      control.removeAttribute('aria-activedescendant');
      return;
    }
    item.setAttribute('aria-selected', 'true');
    control.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  }

  #pick(index: number): void {
    const choice = this.#shown[index];
    if (!choice || choice.disabled || this.disabled) return;
    this.close();
    if (choice.value === this.#value) return;
    this.#value = choice.value;
    this.#draw();
    this.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Adds `key` to what was typed and moves to the choice it names. */
  #type(key: string): void {
    const now = Date.now();
    this.#typed = now - this.#typedAt > TYPEAHEAD_MS ? key : this.#typed + key;
    this.#typedAt = now;
    const from = this.open ? this.#active : this.#index;
    const found = matchTyped(this.#choices, this.#typed, from);
    if (!this.open) this.#show(found === -1 ? undefined : found);
    else if (found !== -1) this.#activate(found);
  }

  #key(event: KeyboardEvent): void {
    if (this.disabled) return;
    const typing =
      (this.#letters || this.open) &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      // A space while typing a name is part of it; otherwise it picks. On
      // a closed filtered picker it only opens the menu.
      (event.key !== ' ' ||
        (!this.#filterLabel && Date.now() - this.#typedAt <= TYPEAHEAD_MS));
    if (typing) {
      event.preventDefault();
      if (this.#filterLabel) this.#show(undefined, event.key);
      else this.#type(event.key);
      return;
    }
    const handled = this.open ? this.#keyOpen(event) : this.#keyClosed(event);
    if (handled) event.preventDefault();
  }

  #keyClosed(event: KeyboardEvent): boolean {
    switch (event.key) {
      case ' ':
        if (!this.#onSpace) this.#show();
        // Shift+Space and the like are the view's (selecting a task).
        else if (event.shiftKey || event.ctrlKey || event.metaKey) return false;
        else this.#onSpace();
        return true;
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Enter':
        this.#show();
        return true;
      case 'Home':
        this.#show(edge(this.#choices, 1));
        return true;
      case 'End':
        this.#show(edge(this.#choices, -1));
        return true;
      default:
        return false;
    }
  }

  #keyOpen(event: KeyboardEvent): boolean {
    const choices = this.#shown;
    const active = this.#active;
    switch (event.key) {
      case 'ArrowDown':
        this.#activate(stepFrom(choices, active, 1));
        return true;
      case 'ArrowUp':
        if (event.altKey) this.#pick(active);
        else this.#activate(stepFrom(choices, active, -1));
        return true;
      case 'PageDown':
      case 'PageUp':
        this.#activate(this.#paged(event.key === 'PageDown' ? 1 : -1));
        return true;
      case 'Home':
      case 'End':
        this.#activate(edge(choices, event.key === 'Home' ? 1 : -1));
        return true;
      case 'Enter':
      case ' ':
        this.#pick(active);
        return true;
      case 'Escape':
        // Only the menu closes, not the view behind it.
        event.stopPropagation();
        this.close();
        return true;
      case 'Tab':
        this.#pick(active);
        return false;
      default:
        return false;
    }
  }

  #paged(step: 1 | -1): number {
    let at = this.#active;
    for (let moved = 0; moved < PAGE; moved += 1) {
      const next = stepFrom(this.#shown, at, step);
      if (next === at) break;
      at = next;
    }
    return at;
  }
}

/** A choice's icon, before its words (`.picker-icon`). */
export function choiceIcon(name: IconName, color?: string): SVGSVGElement {
  const glyph = icon(name);
  glyph.classList.add('picker-icon');
  if (color) glyph.dataset.color = color;
  return glyph;
}

if (!customElements.get(TAG)) {
  customElements.define(TAG, Picker, { extends: 'button' });
}

/** A picker with `options` set; see `Picker`. */
export function createPicker(options: PickerOptions = {}): Picker {
  return Picker.create(options);
}
