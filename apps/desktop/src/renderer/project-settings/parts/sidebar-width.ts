import { SIDEBAR_WIDTH, type Project } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import type { ProjectSettingsContext } from '../group.ts';
import { settingRow } from '../setting-row.ts';

/**
 * The sidebar's width as a number (#1225), the way to set it without
 * dragging, and a button that takes it back to the usual one. Dragging the
 * sidebar's edge makes the same change.
 */
export function sidebarWidthSetting(
  context: ProjectSettingsContext,
  project: Project,
): HTMLElement {
  const saved = project.sidebar?.width ?? undefined;
  const input = el('input', {
    type: 'number',
    min: String(SIDEBAR_WIDTH.min),
    max: String(SIDEBAR_WIDTH.max),
    step: '10',
    value: String(saved ?? SIDEBAR_WIDTH.usual),
  });
  input.id = 'project-settings-sidebar-width';
  input.className = 'field';
  input.dataset['focusKey'] = 'sidebar:width';
  const send = (next: number | null) =>
    context
      .save(project.id, { sidebar: { width: next } })
      .catch((error: unknown) => {
        context.onError(error);
        context.redraw();
      });
  // Half-typed numbers are no width: wait for a whole one, in range.
  input.addEventListener('change', () => {
    const typed = Number(input.value);
    const ok =
      !input.validity.badInput &&
      Number.isInteger(typed) &&
      typed >= SIDEBAR_WIDTH.min &&
      typed <= SIDEBAR_WIDTH.max;
    if (!ok) {
      input.value = String(saved ?? SIDEBAR_WIDTH.usual);
      context.onError(
        new Error(
          `The sidebar is between ${SIDEBAR_WIDTH.min} and ${SIDEBAR_WIDTH.max} pixels wide.`,
        ),
      );
      return;
    }
    if (typed !== (saved ?? SIDEBAR_WIDTH.usual)) void send(typed);
  });
  const usual = button('Use the usual width', () => {
    if (saved !== undefined) void send(null);
  });
  usual.dataset['focusKey'] = 'sidebar:width-reset';
  if (saved === undefined) usual.setAttribute('aria-disabled', 'true');
  const row = settingRow(
    input,
    'Width of the sidebar (pixels)',
    'Between 200 and 400. You can also drag the sidebar’s edge, or press Left and Right on it.',
  );
  row.append(usual);
  return row;
}
