import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { type MenuChoice } from '../menu-button.ts';
import type { FilterBar } from '../search-filters/filter-bar.ts';
import {
  FILTER_DEFS,
  valueChoices,
  type FilterDef,
  type ValueChoice,
} from '../search-filters/filter-defs.ts';
import { chipLabel } from '../search-filters/filter-words.ts';
import type { FilterName, FilterProject } from '@ariadne/database';
import { createAnchoredMenu } from './anchored-menu.ts';
import { createWordsPrompt } from './words-prompt.ts';

/** A line of the Filter menu: a filter and how it is typed. */
interface FilterLine extends MenuChoice {
  def: FilterDef;
}

/** A line of a filter's values: a value to set, or a word to add or drop. */
interface ValueLine extends MenuChoice {
  value?: ValueChoice;
  /** Opens the field for a new phrase or word. */
  add?: true;
  /** A phrase or word to take off. */
  drop?: string;
  /** Takes the flag off the filter (a ticked state). */
  dropFlag?: string;
}

/** A filter that holds a list of words, whose menu adds and drops them. */
const isWords = (
  def: FilterDef,
): def is FilterDef & { name: 'phrases' | 'excluded' } =>
  def.name === 'phrases' || def.name === 'excluded';

/** The filter that takes one typed sender, asked for in a field. */
const isSender = (def: FilterDef) => def.name === 'from';

export interface FilterMenu {
  /** The Filter button, at the start of the row under the tabs. */
  readonly button: HTMLButtonElement;
  /** Opens the list of filters (Ctrl+F). */
  open(): void;
  /** Closes whatever is open, as the window closes. */
  close(): void;
  /** Opens the values of the filter `name`, under `chip` (a chip pressed). */
  edit(name: FilterName, chip: HTMLElement): void;
}

/** What the field for words asks, for each list filter. */
const ASK: Record<'phrases' | 'excluded' | 'from', string> = {
  phrases: 'Exact phrase',
  excluded: 'Word to leave out',
  from: 'Sender name or address',
};

/** The lines of a filter's values menu: its values, or words to add and drop. */
function valueLinesOf(
  def: FilterDef,
  bar: FilterBar,
  { projects, now }: { projects: readonly FilterProject[]; now: Date },
): ValueLine[] {
  if (isWords(def)) {
    const kept = bar.chosen[def.name] ?? [];
    return [
      { label: `Add ${ASK[def.name].toLowerCase()}…`, add: true },
      ...kept.map((item, index) => ({
        label: `Remove ${def.name === 'phrases' ? `“${item}”` : `−${item}`}`,
        drop: item,
        ...(index === 0 ? { separator: true } : {}),
      })),
    ];
  }
  if (isSender(def)) {
    const { from } = bar.chosen;
    return [
      { label: 'Any sender', value: { label: 'Any sender', checked: !from } },
      {
        label: from ? `From “${from}”: change…` : 'Choose a sender…',
        add: true,
        separator: true,
      },
    ];
  }
  return valueChoices(def.name, { projects, now, current: bar.chosen }).map(
    (value) => ({
      value,
      label: value.label,
      checked: value.checked,
      ...(value.item !== undefined && value.checked
        ? { dropFlag: value.item }
        : {}),
      ...(value.separator ? { separator: true } : {}),
    }),
  );
}

/**
 * The Filter button (#1696): lists every filter with the way it is typed
 * beside it, and opens the values of the one chosen (ticks to change it,
 * the first line to clear it, a field for a phrase). Chips open the same
 * values. The box keeps the keys when a menu closes.
 */
export function createFilterMenu(options: {
  input: HTMLInputElement;
  /** The search window, which holds the menus. */
  host: HTMLElement;
  bar: FilterBar;
  projects(): readonly FilterProject[];
  now?: () => Date;
}): FilterMenu {
  const { input, bar } = options;
  const now = () => options.now?.() ?? new Date();
  const open = button('', () => (list.isOpen ? list.close(false) : show()), {
    className: 'quiet small palette-tool',
    tabIndex: -1,
  });
  open.append(icon('filter'), 'Filter');
  open.setAttribute('aria-haspopup', 'menu');
  open.addEventListener('mousedown', (event) => event.preventDefault());
  // Focus returned here goes on to the box.
  open.addEventListener('focus', () => {
    if (!list.isOpen && !values.isOpen) input.focus();
  });
  let current: FilterDef | undefined;
  /** What the open values menu hangs under. */
  let under: HTMLElement = open;

  const prompt = createWordsPrompt({ input, host: options.host });
  const listElement = el('div');
  const valuesElement = el('div');
  options.host.append(listElement, valuesElement);

  const list = createAnchoredMenu<FilterLine>({
    menu: listElement,
    label: 'Filter by',
    choices: () =>
      FILTER_DEFS.map((def) => ({
        def,
        label: def.title,
        shortcut: def.typed,
      })),
    choose: ({ def }) => choose(def),
  });
  const values = createAnchoredMenu<ValueLine>({
    menu: valuesElement,
    label: 'Values',
    choices: () => (current ? valueLines(current) : []),
    choose: (line) => pick(line),
  });

  const labelOf = (name: FilterName) =>
    chipLabel(name, bar.chosen, now()) || undefined;

  const valueLines = (def: FilterDef) =>
    valueLinesOf(def, bar, { projects: options.projects(), now: now() });

  function show(): void {
    prompt.close();
    values.close(false);
    list.open(open);
  }

  /** A filter chosen in the list: set it, flip it, or open its values. */
  function choose(def: FilterDef): void {
    if (def.entry === 'flag') {
      bar.choose(def.name, labelOf(def.name) ? undefined : { titleOnly: true });
      input.focus();
      return;
    }
    openValues(def, open);
  }

  function openValues(def: FilterDef, anchor: HTMLElement): void {
    current = def;
    under = anchor;
    // Nothing set yet: ask for the words at once.
    if (isWords(def) && (bar.chosen[def.name] ?? []).length === 0)
      return ask(def);
    if (isSender(def) && !bar.chosen.from) return ask(def);
    values.open(anchor);
  }

  function ask(def: FilterDef): void {
    const name = isSender(def) ? 'from' : isWords(def) ? def.name : undefined;
    if (!name) return;
    prompt.open(under, {
      label: ASK[name],
      add: (words) => {
        bar.choose(
          name,
          name === 'from' ? { from: words } : { [name]: [words] },
        );
        input.focus();
      },
    });
  }

  function pick(line: ValueLine): void {
    const def = current;
    if (!def) return;
    if (line.add) return ask(def);
    if (line.drop !== undefined && isWords(def)) {
      bar.dropItem(def.name, line.drop);
    } else if (line.dropFlag !== undefined) {
      bar.dropItem('is', line.dropFlag);
    } else if (line.value) {
      bar.choose(def.name, line.value.filters);
    }
    input.focus();
  }

  return {
    button: open,
    open: show,
    close() {
      list.close(false);
      values.close(false);
      prompt.close();
    },
    edit(name, chip) {
      const def = FILTER_DEFS.find((each) => each.name === name);
      if (!def) return;
      list.close(false);
      prompt.close();
      if (def.entry === 'flag') {
        bar.choose(name, undefined);
        input.focus();
        return;
      }
      openValues(def, chip);
    },
  };
}
