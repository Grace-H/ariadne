import type { ConversationMessage } from '@ariadne/contracts';
import { el } from '../../dom.ts';

/** Failures stand alone so closing a successful run never hides a problem. */
export function toolHistory(message: ConversationMessage): HTMLElement[] {
  const rows: HTMLElement[] = [];
  const tools = message.tools ?? [];
  // Several folds say which one they are, so a screen reader can tell them apart.
  let groups = 0;
  let open = false;
  for (const tool of tools) {
    if (tool.failed) open = false;
    else {
      if (tool.newGroup || !open) groups += 1;
      open = true;
    }
  }
  let group = 0;
  let labels: string[] = [];
  function flush() {
    if (!labels.length) return;
    const count = labels.length;
    const summary = el('summary', {
      textContent: count === 1 ? 'Used 1 tool' : `Used ${String(count)} tools`,
    });
    group += 1;
    if (groups > 1)
      summary.setAttribute(
        'aria-label',
        `${summary.textContent}, group ${String(group)} of ${String(groups)}`,
      );
    summary.dataset.focusKey = `tools-${String(message.id)}-${String(rows.length)}`;
    rows.push(
      el(
        'details',
        { className: 'chat-tools' },
        summary,
        el('ol', {}, ...labels.map((textContent) => el('li', { textContent }))),
      ),
    );
    labels = [];
  }
  for (const tool of tools) {
    if (tool.newGroup || tool.failed) flush();
    if (tool.failed)
      rows.push(
        el('p', {
          className: 'chat-error',
          textContent: `Failed: ${tool.label}`,
        }),
      );
    else labels.push(tool.label);
  }
  flush();
  return rows;
}
