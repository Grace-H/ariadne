import { button, el } from '../dom.ts';
import { placeMenu } from '../picker/place.ts';

export interface WordsPrompt {
  readonly isOpen: boolean;
  /** Asks for words under `anchor`; `add` gets them once Enter is pressed. */
  open(
    anchor: HTMLElement,
    ask: { label: string; add(words: string): void },
  ): void;
  close(): void;
}

/**
 * A small field for a phrase or a word to leave out, opened from the Filter
 * menu or a chip. Enter adds what was typed, Esc closes it, and either way
 * the keys go back to the search box.
 */
export function createWordsPrompt(options: {
  /** The search box, which gets the keys back. */
  input: HTMLInputElement;
  /** The element it lives in, inside the search window. */
  host: HTMLElement;
}): WordsPrompt {
  const { input } = options;
  const field = el('input', {
    type: 'text',
    className: 'field small',
    maxLength: 200,
  });
  field.setAttribute('autocomplete', 'off');
  field.setAttribute('spellcheck', 'false');
  let add: ((words: string) => void) | undefined;
  const done = button('Add', () => submit(), { className: 'small' });
  done.addEventListener('mousedown', (event) => event.preventDefault());
  const element = el('div', { className: 'palette-prompt menu' }, field, done);
  element.popover = 'manual';
  element.hidden = true;
  options.host.append(element);

  const isOpen = () => !element.hidden;

  function close(): void {
    if (!isOpen()) return;
    document.removeEventListener('pointerdown', pressOutside);
    element.hidePopover();
    element.hidden = true;
    add = undefined;
    input.focus();
  }

  function pressOutside(event: PointerEvent): void {
    if (!element.contains(event.target as Node)) close();
  }

  function submit(): void {
    const words = field.value.replace(/\s+/g, ' ').trim();
    const run = add;
    if (!words || !run) return;
    close();
    run(words);
  }

  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  return {
    get isOpen() {
      return isOpen();
    },
    open(anchor, ask) {
      add = ask.add;
      field.value = '';
      field.setAttribute('aria-label', ask.label);
      element.setAttribute('aria-label', ask.label);
      field.placeholder = ask.label;
      element.hidden = false;
      element.showPopover();
      const { left, top } = placeMenu(
        anchor.getBoundingClientRect(),
        { width: element.offsetWidth, height: element.offsetHeight },
        { width: innerWidth, height: innerHeight },
      );
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
      document.addEventListener('pointerdown', pressOutside);
      field.focus();
    },
    close,
  };
}
