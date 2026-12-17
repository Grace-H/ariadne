import type { AgentRun, ConnectionId } from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { createMenu, placeMenu, type MenuChoice } from '../../menu-button.ts';
import {
  addResultActions,
  type ResultAction,
} from '../../search-window/result-actions.ts';
import type { RunsContext } from './context.ts';
import {
  canContinue,
  canResume,
  continueRun,
  resumeRun,
  targetsOf,
} from './limit-actions.ts';

/*
 * A run row's menu (right-click, the Menu key or Shift+F10): Resume now and
 * Stop waiting for a run waiting for its limit, and Continue on… each tool
 * or account with room (#1052, #1053). Rows with nothing to offer open none.
 */

interface RowChoice extends MenuChoice {
  run(): void;
  /** Continue on… lists its targets one level down in search. */
  continues?: boolean;
}

/** The choices for `run`; `changed` takes what the host answers. */
function rowChoices(
  context: RunsContext,
  run: AgentRun,
  changed: (run: AgentRun) => void,
): RowChoice[] {
  const choices: RowChoice[] = [];
  if (canResume(run))
    choices.push({
      label: 'Resume now',
      run: () => void resumeRun(context, run.id, changed),
    });
  if (canContinue(run))
    targetsOf(run).forEach((target, index) =>
      choices.push({
        label: target.label,
        continues: true,
        ...(index === 0
          ? { group: 'Continue on', separator: choices.length > 0 }
          : target.group
            ? { group: target.group, separator: true }
            : {}),
        run: () => void go(target.connection),
      }),
    );
  if (canResume(run))
    choices.push({
      label: 'Stop waiting',
      separator: true,
      run: () =>
        void context.api
          .call('runs.stop', { id: run.id })
          .then(changed)
          .catch(context.onError),
    });
  return choices;

  function go(connection: ConnectionId) {
    return continueRun(context, run.id, connection, changed);
  }
}

/** The choices as search offers them: the targets to continue on go one level down. */
function searchActions(choices: readonly RowChoice[]): ResultAction[] {
  const targets = choices.filter((choice) => choice.continues);
  const others = choices.filter((choice) => !choice.continues);
  return [
    ...others.map(({ label, run }) => ({ label, run })),
    ...(targets.length > 0
      ? [
          {
            label: 'Continue on…',
            more: () => targets.map(({ label, run }) => ({ label, run })),
          },
        ]
      : []),
  ];
}

/** Adds the row menu to `list`, whose rows are `.runs-item` buttons; `render` redraws it. */
export function addRunRowMenu(
  context: RunsContext,
  list: HTMLElement,
  render: () => void,
): HTMLElement {
  // The host's answer comes as an event too; taking it now saves a wait.
  const changed = (run: AgentRun) => {
    if (context.list.put(run)) render();
  };
  // A run found in search offers the same choices without being opened.
  addResultActions((hit) => {
    const run = hit.kind === 'run' && context.list.get(hit.id);
    return run && context.connected
      ? searchActions(rowChoices(context, run, changed))
      : undefined;
  });
  const panel = el('div', { className: 'menu runs-row-menu' });
  panel.setAttribute('aria-label', 'Run actions');
  let opener: HTMLElement | undefined;
  let shown: RowChoice[] = [];
  const menu = createMenu<RowChoice>({
    menu: panel,
    opener: () => opener,
    choices: () => shown,
    choose: (choice) => {
      opener?.focus();
      choice.run();
    },
  });
  function open(row: HTMLElement, at?: MouseEvent): boolean {
    const run = context.list.get(row.dataset['runId'] ?? '');
    shown = run && context.connected ? rowChoices(context, run, changed) : [];
    if (shown.length === 0) return false;
    if (menu.isOpen) menu.close(false);
    opener = row;
    menu.open();
    placeMenu(panel, row, at);
    return true;
  }
  const rowOf = (event: Event) =>
    (event.target as Element).closest<HTMLElement>('.runs-item');
  list.addEventListener('contextmenu', (event) => {
    const row = rowOf(event);
    if (row && open(row, event)) event.preventDefault();
  });
  list.addEventListener('keydown', (event) => {
    const row = rowOf(event);
    if (
      row &&
      (event.key === 'ContextMenu' ||
        (event.shiftKey && event.key === 'F10')) &&
      open(row)
    )
      event.preventDefault();
  });
  // Scrolling the list moves the row away: the menu closes with it.
  list.addEventListener('scroll', () => menu.close(false), {
    passive: true,
    capture: true,
  });
  return panel;
}
