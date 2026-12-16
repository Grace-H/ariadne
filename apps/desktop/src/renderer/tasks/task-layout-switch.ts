import {
  DATABASE_LAYOUT_NAMES,
  TASK_LAYOUTS,
  type TasksLayout,
} from '@ariadne/contracts';
import type { Command } from '../commands/registry.ts';
import { LAYOUT_KEY, type TasksContext } from './tasks-context.ts';

/** The layout last chosen, or the list. */
export function storedLayout(storage: Pick<Storage, 'getItem'>): TasksLayout {
  try {
    const stored = storage.getItem(LAYOUT_KEY);
    return TASK_LAYOUTS.find((layout) => layout === stored) ?? 'list';
  } catch {
    // Storage unavailable: start on the list.
    return 'list';
  }
}

export interface LayoutSwitch {
  readonly element: HTMLElement;
  commands(): Command[];
  /** Marks the layout shown. */
  render(): void;
}

/** Buttons that switch between the layouts and remember the choice. */
export function createLayoutSwitch(context: TasksContext): LayoutSwitch {
  const element = document.createElement('div');
  element.className = 'segmented';
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', 'Layout');
  const buttons = TASK_LAYOUTS.map((value) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.layout = value;
    button.textContent = DATABASE_LAYOUT_NAMES[value];
    button.addEventListener('click', () => setLayout(value));
    return button;
  });
  element.append(...buttons);

  function setLayout(value: TasksLayout): void {
    if (context.layout === value) return;
    context.layout = value;
    context.remember();
    context.render();
  }

  return {
    element,
    commands() {
      if (context.root.hidden || context.openId) return [];
      return (['calendar', 'timeline'] as const).map((layout) => ({
        id: 'tasks.layout.' + layout,
        title: 'Show tasks on a ' + layout,
        keywords: ['layout', 'date', 'due'],
        run: () => setLayout(layout),
      }));
    },
    render() {
      for (const button of buttons) {
        button.setAttribute(
          'aria-pressed',
          String(button.dataset.layout === context.layout),
        );
      }
    },
  };
}
