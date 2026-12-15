import type { ConnectionId } from '@ariadne/contracts';
import { connectionWords } from '../../connection-checks.ts';
import { nameOf } from '../../connection-names.ts';
import { button, el } from '../../dom.ts';
import type { Picker } from '../../picker/picker.ts';
import { connectionOf, type ProjectOf } from './connection-note.ts';

const QUESTIONS = [
  'What needs my attention?',
  'Which tasks are due this week?',
  'What meetings do I have tomorrow?',
];

/**
 * Shortcuts to the same connections and models as the question box. Create
 * it once per composer: its list item moves between transcripts.
 */
export function createIntro(
  input: HTMLTextAreaElement,
  picker: Picker,
  project: ProjectOf,
  openConnection: (id: ConnectionId) => void,
) {
  const choices = el('div', { className: 'segmented' });
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Connection');
  const setup = button('Connect a tool in Settings', () =>
    openConnection(connectionOf(picker.value, project)),
  );
  const examples = QUESTIONS.map((question) =>
    button(question, () => {
      input.focus();
      // Keep any draft the user has already started.
      input.value = input.value.trim()
        ? input.value + '\n' + question
        : question;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }),
  );
  const element = el(
    'li',
    { className: 'chat-intro' },
    'Ask about your workspace or update pages and tasks. Beside a page (Ctrl+J) the open page goes along; attach files with Ctrl+U, or type @ to attach a page or task. Every change is listed under its reply, where you can undo it.',
    choices,
    setup,
    el('div', { className: 'chat-examples' }, ...examples),
  );

  // Keep the buttons in place through checks, renames and picker changes.
  const buttons = new Map<ConnectionId, HTMLButtonElement>();
  function refresh(): void {
    const selected = connectionOf(picker.value, project);
    const ready = new Map<ConnectionId, string>();
    let checking = false;
    for (const choice of picker.choices) {
      if (choice.disabled) continue;
      const id = connectionOf(choice.value, project);
      if (connectionWords(id).state === 'checking') checking = true;
      // Each tool lists its default first. Local lists actual models only.
      if (!ready.has(id) && connectionWords(id).state === 'ready')
        ready.set(id, choice.value);
    }
    for (const [id, control] of buttons) {
      if (ready.has(id)) continue;
      if (control === document.activeElement) input.focus();
      control.remove();
      buttons.delete(id);
    }
    let index = 0;
    for (const [id, value] of ready) {
      let control = buttons.get(id);
      if (!control) {
        control = button(nameOf(id), () => {
          if (connectionOf(picker.value, project) === id) return;
          picker.value = control!.value;
          picker.dispatchEvent(new Event('change'));
        });
        buttons.set(id, control);
      }
      // Moving a node only when it is out of place keeps focus on it.
      if (choices.children.item(index) !== control)
        choices.insertBefore(control, choices.children.item(index));
      control.value = value;
      control.textContent = nameOf(id);
      control.setAttribute('aria-pressed', String(id === selected));
      index++;
    }
    choices.hidden = ready.size === 0;
    if (ready.size && setup === document.activeElement) input.focus();
    // Nothing to say about setup until the checks have answered.
    setup.hidden = ready.size > 0 || checking;
  }
  return { element, refresh };
}
