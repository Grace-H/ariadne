import {
  type Page,
  type Project,
  type SavedView,
  type SidebarChange,
  type SidebarPart,
} from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { icon } from '../../icons.ts';
import { factsFor, partDetail, partLabel } from '../../sidebar/part-edit.ts';
import { askSearchEdit } from '../../sidebar/search-edit.ts';

/** What a row of the sidebar's parts needs from Settings. */
export interface PartRowContext {
  /** Makes a change to the project's parts; `focusKey` gets the keyboard after. */
  change(project: Project, request: SidebarChange, focusKey: string): void;
  pages(): readonly Page[];
  views(): readonly SavedView[];
}

/** A button that stays focusable at the end of the list, and then does nothing. */
function control(
  { text, name, key }: { text: string; name: string; key: string },
  run: () => void,
  off = false,
): HTMLButtonElement {
  const element = button(text, () => {
    if (!off) run();
  });
  element.className = 'setting-part-action';
  element.setAttribute('aria-label', name);
  element.dataset['focusKey'] = key;
  if (off) element.setAttribute('aria-disabled', 'true');
  return element;
}

/** One part in Settings: its switch, ↑ ↓ to move it and ✕ to take it out. */
export function partRow(
  context: PartRowContext,
  project: Project,
  part: SidebarPart,
  place: [number, number],
): HTMLElement {
  const [index, total] = place;
  const { change } = context;
  const facts = factsFor(project, context.pages(), context.views());
  const label = partLabel(part, facts.pages, context.views());
  const detail = partDetail(part, facts.pages, context.views());
  const box = el('input', { type: 'checkbox', checked: !part.hidden });
  box.dataset['focusKey'] = `sidebar:part:${part.id}`;
  box.addEventListener('change', () =>
    change(
      project,
      { action: box.checked ? 'show' : 'hide', part: part.id },
      `sidebar:part:${part.id}`,
    ),
  );
  const move = (by: number) =>
    change(
      project,
      { action: 'move', part: part.id, index: index + by },
      `sidebar:${by < 0 ? 'up' : 'down'}:${part.id}`,
    );
  const remove = control(
    { text: '', name: `Remove ${label}`, key: `sidebar:remove:${part.id}` },
    () => change(project, { action: 'remove', part: part.id }, 'sidebar:add'),
  );
  remove.append(icon('close'));
  remove.title = 'Remove from the sidebar';
  const editSearch =
    part.type === 'search'
      ? [
          control(
            {
              text: 'Edit…',
              name: `Edit ${label}`,
              key: `sidebar:edit:${part.id}`,
            },
            () => {
              const opener = document.activeElement as HTMLElement;
              void askSearchEdit(part, opener).then((request) => {
                if (request)
                  change(project, request, `sidebar:edit:${part.id}`);
              });
            },
          ),
        ]
      : [];
  return el(
    'div',
    { className: 'setting-part' },
    el(
      'label',
      { className: 'setting-check' },
      box,
      `Show ${label}`,
      ...(detail && detail !== label
        ? [el('span', { className: 'hint', textContent: ` ${detail}` })]
        : []),
    ),
    control(
      { text: '↑', name: `Move ${label} up`, key: `sidebar:up:${part.id}` },
      () => move(-1),
      index === 0,
    ),
    control(
      { text: '↓', name: `Move ${label} down`, key: `sidebar:down:${part.id}` },
      () => move(1),
      index === total - 1,
    ),
    ...editSearch,
    remove,
  );
}
