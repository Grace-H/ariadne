import type { RunEvent, RunFile } from '@ariadne/contracts';
import { prettyInput, toolSummary } from '../tool-text.ts';
import {
  TimelineRows,
  type TimelineRow,
  type OtherEvent,
  type ToolRow,
} from '../state/timeline-rows.ts';
import {
  groupLabel,
  groupTools,
  type ToolGroup,
} from '../state/tool-groups.ts';
import { icon } from '../../icons.ts';
import { button, el } from '../../dom.ts';
import { createVirtualList } from '../../virtual-list/virtual-list.ts';
import type { RunNotes } from '../../project-memory/run-notes.ts';

export interface Timeline {
  readonly element: HTMLOListElement;
  /** Adds events at the end; a tool's result lands under its call. */
  append(events: readonly RunEvent[]): void;
  /** Adds events from before the first ones, as older pages load. */
  prepend(events: readonly RunEvent[]): void;
  clear(): void;
}

/** A guess at a row's height before it is drawn: one line of text. */
const ROW_HEIGHT = 40;

/**
 * What happened in a run: messages, tool calls and their results, notes.
 * `speaker` names who wrote the agent's messages (Claude, Codex); `notes`
 * draws the notes it saved to project memory. Long runs draw only the rows
 * in view, so twenty thousand events open as fast as twenty.
 */
export function createTimeline(
  speaker: () => string,
  notes: Pick<RunNotes, 'row'>,
): Timeline {
  const element = el('ol', { className: 'run-timeline' });
  element.setAttribute('aria-label', 'What happened');
  let rows = new TimelineRows();
  /** Tool rows the user opened, so they stay open when drawn again. */
  let opened = new Set<string>();
  const expanded = new Set<string>();
  const fullOutputs = new Set<number>();
  const list = createVirtualList<TimelineRow | ToolGroup>({
    container: element,
    key: (row) => row.key,
    render(row) {
      if (row.kind === 'group') {
        const header = el('li', { className: 'run-event' }, groupButton(row));
        header.dataset.toolKey = row.calls[0]!.key;
        return header;
      }
      return row.kind === 'tool'
        ? toolRow(row, opened, fullOutputs)
        : item(row.event, speaker, notes);
    },
    spacer: () => el('li'),
    rowHeight: ROW_HEIGHT,
  });

  function groupButton(group: ToolGroup): HTMLButtonElement {
    const control = el('button', {
      type: 'button',
      className: 'quiet small run-tool-group',
    });
    updateGroup(control, group);
    return control;
  }

  function updateGroup(control: HTMLButtonElement, group: ToolGroup): void {
    const label = groupLabel(group);
    if (
      control.textContent !== label ||
      control.getAttribute('aria-expanded') !== String(group.expanded)
    ) {
      control.setAttribute('aria-expanded', String(group.expanded));
      control.replaceChildren(
        icon(group.expanded ? 'chevronDown' : 'chevronRight'),
        label,
      );
    }
    control.onclick = () => {
      for (const call of group.calls) {
        if (group.expanded) expanded.delete(call.key);
        else expanded.add(call.key);
      }
      refresh();
    };
  }

  function showEvents(): void {
    // When a single call becomes a group, keep a call the user is
    // reading visible. Closed groups have no drawn calls.
    for (const key of opened) {
      if (list.row(key)) expanded.add(key);
    }
    refresh();
  }

  function refresh(): void {
    const active = document.activeElement;
    const focused = element.contains(active)
      ? active?.closest<HTMLElement>('li')?.dataset.toolKey
      : undefined;
    const visible = groupTools(rows.rows, expanded);
    list.update(visible);
    for (const row of visible) {
      if (row.kind !== 'group') continue;
      const control = list.row(row.key)?.querySelector('button');
      if (control) updateGroup(control, row);
    }
    if (focused && !element.contains(active)) {
      const group = visible.find(
        (row) =>
          row.kind === 'group' &&
          row.calls.some((call) => call.key === focused),
      );
      list
        .reveal(group?.key ?? focused)
        ?.querySelector<HTMLElement>('button, summary')
        ?.focus();
    }
  }

  return {
    element,
    append(events) {
      const grown = rows.append(events);
      showEvents();
      // Rows drawn already take their new results in place, so a row the
      // user has open or focused stays as it is.
      for (const row of grown) {
        const drawn = list.row(row.key);
        const target = drawn?.querySelector('details') ?? drawn;
        if (target) addResults(target, row, fullOutputs);
      }
    },
    prepend(events) {
      rows.prepend(events);
      showEvents();
    },
    clear() {
      rows = new TimelineRows();
      opened = new Set();
      expanded.clear();
      fullOutputs.clear();
      list.setItems([]);
    },
  };
}

function item(
  event: OtherEvent,
  speaker: () => string,
  notes: Pick<RunNotes, 'row'>,
): HTMLElement {
  switch (event.kind) {
    case 'user':
      return said('run-user', 'You', event.text);
    case 'text':
      return said('run-text', speaker(), event.text);
    case 'permission':
      return note(
        {
          asked: `Asked to use ${event.tool}.`,
          allowed: `${event.tool} allowed.`,
          denied: `${event.tool} denied.`,
        }[event.answer],
      );
    case 'note':
      return note(event.text);
    case 'remembered':
      return notes.row(event);
    case 'setup':
      return setupRow(event);
    case 'result':
      return result(event);
  }
}

function toolRow(
  row: ToolRow,
  opened: Set<string>,
  fullOutputs: Set<number>,
): HTMLElement {
  if (!row.call) {
    const alone = el('li', { className: 'run-event' });
    addResults(alone, row, fullOutputs);
    return alone;
  }
  const summary = toolSummary(row.call.name, row.call.input);
  const details = el(
    'details',
    { className: 'run-tool' },
    el(
      'summary',
      {},
      el('span', { className: 'run-tool-name', textContent: row.call.name }),
      summary ? ` ${summary}` : '',
    ),
    el('pre', { textContent: prettyInput(row.call.input) }),
  );
  details.open = opened.has(row.key);
  details.addEventListener('toggle', () => {
    if (details.open) opened.add(row.key);
    else opened.delete(row.key);
  });
  addResults(details, row, fullOutputs);
  const entry = el('li', { className: 'run-event' }, details);
  entry.dataset.toolKey = row.key;
  return entry;
}

/** Adds the results of `row` that `target` does not show yet. */
function addResults(
  target: HTMLElement,
  row: ToolRow,
  fullOutputs: Set<number>,
): void {
  const shown = target.querySelectorAll(':scope > .run-output').length;
  for (const result of row.results.slice(shown)) {
    const output = el('pre', {
      className: result.isError ? 'run-output run-output-error' : 'run-output',
      textContent: result.text || '(no output)',
    });
    target.append(output);
    if (result.isError && target instanceof HTMLDetailsElement) {
      target.classList.add('run-tool-failed');
      target.open = true;
    }
    const preview = firstLines(result.text);
    if (preview === undefined) continue;
    const toggle = button(
      '',
      () => {
        if (fullOutputs.has(result.id)) fullOutputs.delete(result.id);
        else fullOutputs.add(result.id);
        show();
      },
      { className: 'quiet small' },
    );
    function show() {
      const all = fullOutputs.has(result.id);
      output.textContent = all ? result.text : preview!;
      toggle.textContent = all ? 'Show less' : 'Show all';
      toggle.setAttribute('aria-expanded', String(all));
    }
    show();
    target.append(toggle);
  }
}

/** A final newline ends the last line without adding another. */
function firstLines(text: string): string | undefined {
  let start = 0;
  for (let line = 0; line < 20; line++) {
    const end = text.indexOf('\n', start);
    if (end < 0 || end === text.length - 1) return undefined;
    start = end + 1;
  }
  return text.slice(0, start - 1).replace(/\r$/, '');
}

function said(className: string, who: string, text: string): HTMLElement {
  const words = el('p', { textContent: text });
  // An agent's words can be saved with Remember in project.
  if (className === 'run-text') words.dataset['remember'] = '';
  return el(
    'li',
    { className: `run-event ${className}` },
    el('span', { className: 'run-who', textContent: who }),
    words,
  );
}

function note(text: string): HTMLElement {
  return el('li', { className: 'run-event run-note', textContent: text });
}

/**
 * The setup step of a run's copy: the command running, then done (its
 * output kept behind a toggle) or failed (its output shown, the cause).
 */
function setupRow(event: Extract<RunEvent, { kind: 'setup' }>): HTMLElement {
  const command = el('code', { textContent: event.command });
  if (event.state === 'running')
    return el(
      'li',
      { className: 'run-event run-note run-setup' },
      'Setting up the run’s copy with ',
      command,
      '…',
    );
  const failed = event.state === 'failed';
  const output = el('pre', {
    className: failed ? 'run-output run-output-error' : 'run-output',
    textContent: event.output || '(no output)',
  });
  const summary = failed
    ? el('span', {}, 'Setting up failed: ', command)
    : el('span', {}, 'Set up the run’s copy with ', command);
  if (failed)
    return el(
      'li',
      { className: 'run-event run-setup run-setup-failed' },
      el('p', { className: 'run-setup-title' }, summary),
      output,
    );
  return el(
    'li',
    { className: 'run-event run-setup' },
    el(
      'details',
      { className: 'run-tool' },
      el('summary', {}, summary),
      output,
    ),
  );
}

function result(event: Extract<RunEvent, { kind: 'result' }>): HTMLElement {
  return el(
    'li',
    {
      className: event.isError
        ? 'run-event run-result run-result-error'
        : 'run-event run-result',
    },
    el('span', {
      className: 'run-who',
      textContent: event.isError ? 'Stopped on an error' : 'Finished',
    }),
    event.text ? el('p', { textContent: event.text }) : '',
  );
}

export interface ChangedFiles {
  readonly element: HTMLElement;
  show(files: readonly RunFile[]): void;
}

/** The files a run wrote or edited, as the conversation lists them. */
export function createChangedFiles(): ChangedFiles {
  const element = el('section', { className: 'run-files' });
  element.setAttribute('aria-label', 'Changed files');
  return {
    element,
    show(files) {
      element.replaceChildren(...(files.length === 0 ? [] : fileList(files)));
    },
  };
}

function fileList(files: readonly RunFile[]): Node[] {
  return [
    el('h3', { textContent: `Changed files (${files.length})` }),
    el(
      'ul',
      {},
      ...files.map((file) =>
        el(
          'li',
          {},
          el('code', { textContent: file.path }),
          el('span', {
            className: 'run-file-change',
            textContent: file.change === 'written' ? ' written' : ' edited',
          }),
        ),
      ),
    ),
  ];
}
