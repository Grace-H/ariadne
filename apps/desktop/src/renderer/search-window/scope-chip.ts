import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { createMenuButton, type MenuChoice } from '../menu-button.ts';
import type { FilterProject } from '@ariadne/database';

interface ScopeChoice extends MenuChoice {
  project: FilterProject | undefined;
}

export interface ScopeChip {
  /** The chip, before the box's text. */
  readonly chip: HTMLElement;
  /** All projects, after the box's text. */
  readonly widen: HTMLButtonElement;
  render(project: FilterProject | undefined): void;
}

/**
 * The project a search keeps to, as a chip inside the box (#1695, #1668):
 * **Cave Game ▾** opens the projects and All projects; the quiet **All
 * projects** after the text widens in one press. Neither shows while the
 * search covers every project. The box keeps the keys.
 */
export function createScopeChip(options: {
  input: HTMLInputElement;
  projects(): readonly FilterProject[];
  pick(project: FilterProject | undefined): void;
}): ScopeChip {
  const { input } = options;
  let current: FilterProject | undefined;
  const label = el('span');
  const chip = el(
    'button',
    { type: 'button', className: 'palette-scope', tabIndex: -1 },
    icon('folder'),
    label,
    icon('chevronDown'),
  );
  chip.addEventListener('focus', () => {
    if (!menu.isOpen) input.focus();
  });
  const list = el('div', { className: 'menu' });
  list.hidden = true;
  const menu = createMenuButton<ScopeChoice>({
    button: chip,
    menu: list,
    label: 'Search in',
    floating: true,
    choices: () => [
      { project: undefined, label: 'All projects', checked: !current },
      ...options.projects().map((project, index) => ({
        project,
        label: project.name,
        checked: project.id === current?.id,
        ...(index === 0 ? { separator: true } : {}),
      })),
    ],
    choose: (choice) => {
      options.pick(choice.project);
      input.focus();
    },
  });
  const widen = button('All projects', () => options.pick(undefined), {
    className: 'quiet small palette-widen',
    title: 'Search every project',
    tabIndex: -1,
  });
  widen.addEventListener('mousedown', (event) => event.preventDefault());
  const wrap = el('span', { className: 'palette-scope-wrap' }, chip, list);

  return {
    chip: wrap,
    widen,
    render(project) {
      current = project;
      wrap.hidden = !project;
      widen.hidden = !project;
      if (!project) return;
      label.textContent = project.name;
      chip.setAttribute(
        'aria-label',
        `Searching ${project.name}. Change project`,
      );
    },
  };
}
