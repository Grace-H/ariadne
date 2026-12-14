import { plannedOn } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { showFieldProblem } from '../field-problem/field-problem.ts';
import { createMenu, placeMenu } from '../menu-button.ts';
import { modalDialog, setOthersInert } from '../modal.ts';
import { isMac } from '../shell.ts';
import { didAction } from '../tips/actions.ts';
import type { TodayChanges } from '../today/today-changes.ts';
import type { UpcomingViewOptions } from './upcoming-view.ts';

/** Keep the dialog and menu outside the virtual list, which recycles rows. */
export function upcomingActions(
  options: UpcomingViewOptions,
  list: HTMLElement,
  changes: TodayChanges,
  { today, render }: { today(): string; render(): void },
) {
  const { root } = options;
  const panel = el('div', { className: 'menu upcoming-menu' });
  panel.setAttribute('aria-label', 'Task actions');
  root.append(panel);
  const remembered = rememberedTask(list);
  let opener: HTMLElement | undefined;
  let closeDialog: (() => void) | undefined;
  let dialogOpen = () => false;

  const choice = planChoices(options, changes, today);

  const menu = createMenu({
    menu: panel,
    opener: () => opener,
    closed() {
      document.removeEventListener('scroll', scrolled, true);
      // Let the menu choice restore focus before applying a pending refresh.
      queueMicrotask(render);
    },
    choices: () => {
      const row = opener?.closest<HTMLElement>('.upcoming-task');
      const action = choice(row?.dataset.id);
      return action ? [action] : [];
    },
    choose: (action) => {
      opener?.focus();
      action.run();
    },
  });
  function scrolled(event: Event) {
    if (event.target instanceof Node && event.target.contains(list))
      menu.close(true);
  }

  function open(row: HTMLElement, at?: MouseEvent) {
    if (menu.isOpen) {
      const same = row.contains(opener ?? null);
      menu.close(true);
      if (same) return;
    }
    opener = row.querySelector<HTMLElement>('.upcoming-more') ?? undefined;
    if (!opener) return;
    menu.open();
    placeMenu(panel, opener, at);
    document.addEventListener('scroll', scrolled, true);
  }
  list.addEventListener('click', (event) => {
    const target = event.target as Element;
    const add = target.closest<HTMLElement>('.upcoming-add');
    const head = add?.closest<HTMLElement>('.upcoming-head');
    if (add && head?.dataset.dropDay && !dialogOpen()) {
      const close = addTask(options, head.dataset.dropDay, add);
      closeDialog = close.close;
      dialogOpen = close.isOpen;
    }
    const row = target
      .closest('.upcoming-more')
      ?.closest<HTMLElement>('.upcoming-task');
    if (row) open(row);
  });
  list.addEventListener('contextmenu', (event) => {
    const row = (event.target as Element).closest<HTMLElement>(
      '.upcoming-task',
    );
    if (!row) return;
    event.preventDefault();
    open(row, event);
  });
  list.addEventListener('keydown', (event) => {
    const row = (event.target as Element).closest<HTMLElement>(
      '.upcoming-task',
    );
    if (!row) return;
    if (
      event.key === 'ContextMenu' ||
      (event.shiftKey && event.key === 'F10')
    ) {
      event.preventDefault();
      open(row);
      return;
    }
    if (
      event.key.toLowerCase() !== 't' ||
      event.altKey ||
      event.shiftKey ||
      !(event.ctrlKey || event.metaKey)
    )
      return;
    event.preventDefault();
    if (event.repeat) return;
    didAction('today-key-used');
    choice(row.dataset.id)?.run();
  });
  return {
    /** Whether the task with focus last can go into Today or out of it. */
    canPlan: () => !root.hidden && choice(remembered()) !== undefined,
    /** Ctrl+K's Add to Today, on the task with focus last. */
    plan: () => choice(remembered())?.run(),
    get menuOpen() {
      return menu.isOpen;
    },
    close() {
      menu.close(false);
      closeDialog?.();
    },
  };
}

/** The task whose row had focus last; the palette is modal and keeps it. */
function rememberedTask(list: HTMLElement): () => string | undefined {
  let id: string | undefined;
  list.addEventListener('focusin', (event) => {
    id = taskRow(event.target)?.dataset.id;
  });
  list.addEventListener('focusout', (event) => {
    const to = event.relatedTarget;
    if (!(to instanceof Element && to.closest('[aria-modal="true"]')))
      id = undefined;
  });
  return () => id;
}

/** The change Ctrl+T and the menu make to a task: into Today, or out of it. */
function planChoices(
  { showNotice, onError }: UpcomingViewOptions,
  changes: TodayChanges,
  today: () => string,
) {
  async function plan(id: string, on: boolean) {
    const undo = await changes.set([id], on);
    if (undo)
      showNotice(undo.text, {
        label: 'Undo',
        run: () => void undo.run().catch(onError),
      });
  }
  return (id: string | undefined) => {
    const task = changes.shown().find((t) => t.id === id);
    if (!task) return;
    const on = !plannedOn(task, today());
    return {
      label: on ? 'Add to Today' : 'Remove from Today',
      shortcut: planKeyLabel(),
      run: () => void plan(task.id, on),
    };
  };
}

/** Ctrl+T as the platform writes it. */
export const planKeyLabel = () => (isMac() ? '⌘T' : 'Ctrl+T');

function taskRow(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>('.upcoming-task')
    : null;
}

function addTask(
  options: UpcomingViewOptions,
  dueDate: string,
  opener: HTMLElement,
) {
  const projectId = options.project() ?? null;
  const heading = el('h2', {
    id: 'upcoming-add-title',
    className: 'dialog-title',
    textContent: opener.title,
  });
  const input = el('input', {
    className: 'field',
    placeholder: 'Task title',
    maxLength: 500,
  });
  input.setAttribute('aria-label', 'Task title');
  const problem = el('p', { className: 'field-problem', hidden: true });
  problem.setAttribute('role', 'alert');
  const add = button('Add task', () => void save(), { className: 'primary' });
  const cancel = button('Cancel', () => close());
  const dialog = modalDialog(
    heading.id,
    heading,
    input,
    problem,
    el('div', { className: 'dialog-actions' }, cancel, add),
  );
  options.root.append(dialog);
  dialog.hidden = false;
  setOthersInert(dialog, true);
  input.focus();
  input.addEventListener('input', () => showFieldProblem(input, ''));

  function close() {
    if (!dialog.isConnected) return;
    setOthersInert(dialog, false);
    dialog.remove();
    const from = options.root.querySelector<HTMLElement>(
      `[data-drop-day="${dueDate}"] .upcoming-add`,
    );
    (from ?? options.root.querySelector('h1'))?.focus();
  }
  async function save() {
    const title = input.value.trim();
    if (add.disabled) return;
    if (!title) {
      showFieldProblem(input, 'Give the task a title.');
      input.focus();
      return;
    }
    showFieldProblem(input, '');
    problem.hidden = true;
    input.readOnly = cancel.disabled = add.disabled = true;
    add.textContent = 'Adding…';
    try {
      const task = await options.api.call('tasks.create', {
        title,
        dueDate,
        projectId,
      });
      close();
      options.takeTasks([task]);
    } catch (error) {
      if (!dialog.isConnected) return;
      input.readOnly = cancel.disabled = add.disabled = false;
      add.textContent = 'Add task';
      problem.textContent = errorText(error);
      problem.hidden = false;
      input.focus();
    }
  }
  dialog.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!add.disabled) close();
    } else if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      void save();
    }
  });
  return { close, isOpen: () => dialog.isConnected };
}
