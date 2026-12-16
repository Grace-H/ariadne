/**
 * The choice of what a new project starts from (#1218): Software, Game,
 * Board game, Writing, Research or Empty, each setting the first parts of
 * its sidebar. A field of its own, so the New project walk-through (#1084)
 * can use it as its kind step, and Settings can start a sidebar again from
 * a kind.
 */
import {
  PROJECT_KIND_INFO,
  PROJECT_KINDS,
  type ProjectKind,
} from '@ariadne/contracts';
import { el } from '../dom.ts';
import { createPicker } from '../picker/picker.ts';

export interface KindPicker {
  /** The field and the line that says what the chosen kind sets up. */
  readonly element: HTMLElement;
  /** The kind chosen now. */
  kind(): ProjectKind;
  /** Chooses a kind without raising a change. */
  set(kind: ProjectKind): void;
}

export const DEFAULT_KIND: ProjectKind = 'software';

/** `label` names the field for screen readers. */
export function createKindPicker({
  label = 'Kind of project',
  value = DEFAULT_KIND,
  onChange,
}: {
  label?: string;
  value?: ProjectKind;
  onChange?: (kind: ProjectKind) => void;
} = {}): KindPicker {
  const picker = createPicker({
    className: 'field kind-picker',
    label,
    choices: PROJECT_KINDS.map((kind) => ({
      value: kind,
      text: PROJECT_KIND_INFO[kind].name,
    })),
    value,
  });
  const hint = el('p', { className: 'hint kind-hint' });
  const chosen = (): ProjectKind =>
    PROJECT_KINDS.find((kind) => kind === picker.value) ?? DEFAULT_KIND;
  const describe = () => {
    hint.textContent = PROJECT_KIND_INFO[chosen()].summary;
  };
  describe();
  picker.addEventListener('change', () => {
    describe();
    onChange?.(chosen());
  });
  return {
    element: el('div', { className: 'kind-field' }, picker, hint),
    kind: chosen,
    set(kind) {
      picker.value = kind;
      describe();
    },
  };
}
