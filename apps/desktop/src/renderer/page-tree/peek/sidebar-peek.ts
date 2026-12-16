import type { TreeContext } from '../parts/context.ts';
import type { TreeList } from '../parts/tree-list.ts';
import { createPeek } from './peek.ts';
import { listenForPeek } from './peek-events.ts';

/** The sidebar's peek (#1224): Alt over a row, Space on one, and a command. */
export function createSidebarPeek(ctx: TreeContext, list: TreeList): void {
  const { shell } = ctx;
  const peek = createPeek(shell, { row: (id) => list.row(id) });
  listenForPeek(ctx.tree, peek);
  shell.commands.add({
    id: 'page.peek',
    title: 'Peek at page in the sidebar',
    keywords: ['preview', 'look', 'sidebar'],
    enabled: () =>
      shell.connected &&
      shell.current !== undefined &&
      ctx.rows.some((r) => r.page.id === shell.current?.id),
    run() {
      const id = shell.current?.id;
      if (id && list.reveal(id)) peek.toggle(id);
    },
  });
}
