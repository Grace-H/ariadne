/**
 * The Ask box at the sidebar's foot (#1222): a question about the chosen
 * project, one key away. Enter sends it to the assistant, which opens beside
 * the page (or full screen) with the question asked, in a conversation of
 * the project, so its instructions and memory come along. The box takes no
 * key of its own: Ctrl+J opens the assistant. What is typed stays as a
 * draft for each project until it is sent.
 */
import type { Project } from '@ariadne/contracts';
import { el } from '../dom.ts';
import { icon } from '../icons.ts';
import { anyProject, projectLabel } from '../archived-projects.ts';
import { $, type Shell } from '../shell.ts';
import { askDraft, keepAskDraft, MAX_ASK_CHARS } from './ask-draft.ts';

export interface AskBoxOptions {
  /** The box goes right after this element. */
  after: HTMLElement;
  /** The chosen project, or undefined for all of them. */
  project(): Project | undefined;
  /** Whether the host is connected: only then can the assistant answer. */
  connected(): boolean;
  /**
   * Asks the assistant `text`, which opens with it. False when it can't be
   * asked now; the question then stays in the box.
   */
  ask(text: string): boolean;
  showNotice(text: string): void;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface AskBox {
  readonly element: HTMLFormElement;
  /** The chosen project changed: its name and its draft show. */
  render(): void;
  /** Puts the keyboard in the box. */
  focus(): void;
}

export function createAskBox({
  after,
  project,
  connected,
  ask,
  showNotice,
  storage = localStorage,
}: AskBoxOptions): AskBox {
  const input = el('input', {
    type: 'text',
    className: 'field small ask-input',
    maxLength: MAX_ASK_CHARS,
    autocomplete: 'off',
  });
  const send = el('button', { type: 'submit', className: 'ask-send' });
  send.append(icon('up'));
  send.title = 'Ask (Enter)';
  const form = el('form', { className: 'ask-box' }, input, send);
  form.setAttribute('role', 'search');
  after.after(form);

  /** The draft's key: the project's id, or `all`. */
  let shown: string | undefined;

  function names(): void {
    const chosen = project();
    const about = chosen ? projectLabel(chosen) : 'all projects';
    input.placeholder = `Ask about ${about}`;
    input.setAttribute('aria-label', `Ask about ${about}`);
    form.setAttribute('aria-label', `Ask about ${about}`);
  }

  function ready(): void {
    send.setAttribute('aria-disabled', String(!input.value.trim()));
    send.setAttribute('aria-label', 'Send question');
  }

  function render(): void {
    names();
    const key = project()?.id ?? 'all';
    // Another project: its draft takes the box. The same one is left alone,
    // since a redraw must not change what the user is typing.
    if (key !== shown) {
      shown = key;
      input.value = askDraft(storage, key);
    }
    ready();
  }

  input.addEventListener('input', () => {
    if (shown !== undefined) keepAskDraft(storage, shown, input.value);
    ready();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || shown === undefined) return;
    if (!connected()) {
      showNotice('The assistant needs the host. Your question is kept.');
      return;
    }
    if (!ask(text)) return;
    input.value = '';
    keepAskDraft(storage, shown, '');
    ready();
  });

  render();
  return { element: form, render, focus: () => input.focus() };
}

/** The window's Ask box after Trash, and Ctrl+K's Ask about this project. */
export function mountAskBox(
  shell: Pick<
    Shell,
    | 'projects'
    | 'archivedProjects'
    | 'selectedProject'
    | 'connected'
    | 'showNotice'
    | 'commands'
  >,
  ask: AskBoxOptions['ask'],
): AskBox {
  const box = createAskBox({
    after: $('#trash'),
    project: () => anyProject(shell, shell.selectedProject),
    connected: () => shell.connected,
    ask,
    showNotice: (text) => shell.showNotice(text),
  });
  shell.commands.add({
    id: 'sidebar.ask',
    title: 'Ask about this project',
    keywords: ['assistant', 'question', 'ai', 'chat', 'sidebar'],
    // The box is out of reach while the sidebar is hidden.
    enabled: () => !document.body.classList.contains('sidebar-collapsed'),
    run: () => box.focus(),
  });
  return box;
}
