import { MAX_PROJECT_FOLDERS, type Project } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el, uniqueId } from '../dom.ts';
import { identityChoices } from '../identities/project-identity-field.ts';
import { identitySetup } from '../identities/identity-setup.ts';
import { createIconPicker } from '../page-icons/icon-picker.ts';
import { createPicker } from '../picker/picker.ts';
import { paintTile } from '../rail/tile-look.ts';
import { createKindPicker } from '../sidebar/kind-picker.ts';
import type { Answers, CodeChoice } from './answers.ts';

/** One step as the dialog shows it. */
export interface StepView {
  title: string;
  body: HTMLElement[];
  /** Gets the keyboard when the step shows. */
  focus: HTMLElement;
}

export interface StepContext {
  answers: Answers;
  api: Pick<AriadneBridge, 'pickFolders'>;
  /** The projects whose Instructions could be copied. */
  projects: readonly Pick<Project, 'id' | 'name' | 'icon'>[];
  /** Where a popover (the icon picker) is drawn, inside the dialog. */
  layer: HTMLElement;
  /** Moves to the next step, or creates the project on the last. */
  advance(): void;
  /** Tells the dialog an answer changed, so its buttons follow. */
  changed(): void;
  onError(error: unknown): void;
}

/** One radio of a step: its words, what it does and what picking it does. */
interface RadioOptions {
  group: string;
  value: string;
  text: string;
  hint: string;
  checked: boolean;
  onPick: () => void;
}

/** A radio with its label and a line under it saying what it does. */
function radio({ group, value, text, hint, checked, onPick }: RadioOptions) {
  const input = el('input', { type: 'radio', name: group, value, checked });
  input.addEventListener('change', () => {
    if (input.checked) onPick();
  });
  const hintId = uniqueId('new-project-hint');
  input.setAttribute('aria-describedby', hintId);
  const label = el(
    'label',
    { className: 'new-project-choice' },
    input,
    el(
      'span',
      { className: 'new-project-choice-text' },
      el('span', { className: 'new-project-choice-name', textContent: text }),
      el('span', { className: 'hint', id: hintId, textContent: hint }),
    ),
  );
  return { input, label };
}

/** **Name and kind**: the name, its icon and what it starts from. */
export function nameStep(context: StepContext): StepView {
  const { answers } = context;
  const input = el('input', {
    className: 'field',
    value: answers.name,
    maxLength: 100,
    placeholder: 'Project name',
  });
  input.setAttribute('aria-label', 'Project name');
  // Every keystroke counts: Create project follows the field as it is typed.
  input.addEventListener('input', () => {
    answers.name = input.value;
    context.changed();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    context.advance();
  });
  const tile = button('', (event) => {
    if (icons.isOpen) return icons.close(true);
    icons.open(event.currentTarget as HTMLElement, answers.icon);
  });
  const paint = () => {
    paintTile(tile, {
      name: answers.name || 'New',
      icon: answers.icon,
      color: null,
    });
    tile.classList.add('project-tile');
    tile.title = answers.icon ? 'Change icon' : 'Choose an icon';
    tile.setAttribute(
      'aria-label',
      answers.icon ? `Icon ${answers.icon}. Change it` : 'Choose an icon',
    );
  };
  const icons = createIconPicker({
    parent: context.layer,
    label: 'Project icon',
    pick: (icon) => {
      answers.icon = icon;
      paint();
    },
  });
  tile.setAttribute('aria-haspopup', 'dialog');
  paint();
  input.addEventListener('input', paint);
  const kind = createKindPicker({
    label: 'Kind of project',
    value: answers.kind,
    onChange: (picked) => {
      answers.kind = picked;
    },
  });
  return {
    title: 'Name your project',
    body: [
      el('div', { className: 'new-project-name' }, tile, input),
      el('p', {
        className: 'hint',
        textContent:
          'The icon is an emoji on its tile in the rail. What it starts from sets the first parts of its sidebar; you can change both later in its settings.',
      }),
      kind.element,
    ],
    focus: input,
  };
}

/** **Where the code is**: clone, link a folder, or no code. */
export function codeStep(context: StepContext): StepView {
  const { answers } = context;
  const group = uniqueId('new-project-code');
  const pick = (code: CodeChoice) => () => {
    answers.code = code;
    draw();
    context.changed();
  };
  const choices = [
    radio({
      group,
      value: 'clone',
      text: 'Clone a repository',
      hint: 'Pick one from your GitHub account or paste its address. It is cloned next, as this project’s identity.',
      checked: answers.code === 'clone',
      onPick: pick('clone'),
    }),
    radio({
      group,
      value: 'link',
      text: 'Link a folder I already have',
      hint: 'Use a folder on this computer as the project’s code.',
      checked: answers.code === 'link',
      onPick: pick('link'),
    }),
    radio({
      group,
      value: 'none',
      text: 'No code',
      hint: 'For a book, a game design or research. Agents then work in the project’s shared folder.',
      checked: answers.code === 'none',
      onPick: pick('none'),
    }),
  ];
  const folders = el('ul', { className: 'new-project-folders' });
  folders.setAttribute('aria-label', 'Folders to link');
  const choose = button('Choose folder…', () => {
    choose.setAttribute('aria-disabled', 'true');
    context.api
      .pickFolders()
      .then((paths) => {
        for (const path of paths) {
          if (
            !answers.folders.includes(path) &&
            answers.folders.length < MAX_PROJECT_FOLDERS
          )
            answers.folders.push(path);
        }
        draw();
        context.changed();
      })
      .catch(context.onError)
      .finally(() => choose.removeAttribute('aria-disabled'));
  });
  const status = el('p', { className: 'visually-hidden' });
  status.setAttribute('role', 'status');

  function draw(): void {
    const linking = answers.code === 'link';
    choose.hidden = !linking;
    folders.hidden = !linking || answers.folders.length === 0;
    folders.replaceChildren(
      ...answers.folders.map((path) => {
        const remove = button('Remove', () => {
          answers.folders = answers.folders.filter((each) => each !== path);
          status.textContent = `Removed ${path}`;
          draw();
          context.changed();
          choose.focus();
        });
        remove.setAttribute('aria-label', `Remove ${path}`);
        return el(
          'li',
          {},
          el('span', { className: 'new-project-path', textContent: path }),
          remove,
        );
      }),
    );
  }
  draw();
  return {
    title: 'Where does the work live?',
    body: [...choices.map((each) => each.label), choose, folders, status],
    focus: (choices.find((each) => each.input.checked) ?? choices[0]!).input,
  };
}

/** **Who it works as**: the identity whose accounts clone, commit and run agents. */
export function identityStep(context: StepContext): StepView {
  const { answers } = context;
  const picker = createPicker({
    className: 'field',
    label: 'Identity',
    choices: identityChoices(identitySetup()),
    value: answers.identityId,
  });
  picker.addEventListener('change', () => {
    answers.identityId = picker.value;
  });
  return {
    title: 'Who does it work as?',
    body: [
      el('p', {
        textContent:
          'The identity decides which accounts clone, commit, push and run agents in this project.',
      }),
      picker,
    ],
    focus: picker,
  };
}

/** **Where instructions start**: blank, or a copy of another project's. */
export function instructionsStep(context: StepContext): StepView {
  const { answers } = context;
  const group = uniqueId('new-project-instructions');
  const picker = createPicker({
    className: 'field',
    label: 'Copy instructions from',
    choices: context.projects.map((project) => ({
      value: project.id,
      text: project.icon ? `${project.icon} ${project.name}` : project.name,
    })),
    value: answers.instructionsFrom || context.projects[0]?.id || '',
  });
  const set = (copy: boolean) => {
    answers.instructionsFrom = copy ? picker.value : '';
    picker.hidden = !copy;
  };
  picker.addEventListener('change', () => {
    answers.instructionsFrom = picker.value;
  });
  const blank = radio({
    group,
    value: 'blank',
    text: 'Start blank',
    hint: 'A page with a few headings to fill in: what the project is, how to work and what to avoid.',
    checked: answers.instructionsFrom === '',
    onPick: () => set(false),
  });
  const copy = radio({
    group,
    value: 'copy',
    text: 'Copy another project’s instructions',
    hint: 'The text comes along, not its history. Change it freely: the other project keeps its own.',
    checked: answers.instructionsFrom !== '',
    onPick: () => set(true),
  });
  picker.hidden = answers.instructionsFrom === '';
  return {
    title: 'How does work start?',
    body: [
      el('p', {
        textContent:
          'Instructions say how work is done in a project. Every chat and agent run in it follows them.',
      }),
      blank.label,
      copy.label,
      picker,
    ],
    focus: (answers.instructionsFrom ? copy : blank).input,
  };
}
