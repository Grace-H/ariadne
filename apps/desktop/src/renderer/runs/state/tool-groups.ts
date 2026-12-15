import type { TimelineRow, ToolRow } from './timeline-rows.ts';

export interface ToolGroup {
  kind: 'group';
  key: string;
  calls: ToolRow[];
  expanded: boolean;
}

export function groupLabel({ calls }: ToolGroup): string {
  const count = calls.length;
  if (calls.every((row) => row.call?.name === 'Read'))
    return `Read ${count} files`;
  if (
    calls.every(
      (row) => row.call?.name === 'Bash' || row.call?.name === 'Shell',
    )
  )
    return `Ran ${count} commands`;
  return `${count} tool calls`;
}

/** Keep individual calls virtual even when a very long group is open. */
export function groupTools(
  rows: readonly TimelineRow[],
  expanded: Set<string>,
): (TimelineRow | ToolGroup)[] {
  const visible: (TimelineRow | ToolGroup)[] = [];
  let calls: ToolRow[] = [];
  function flush() {
    if (calls.length === 1) visible.push(calls[0]!);
    if (calls.length > 1) {
      // Remember expansion by call so it survives a page joining the
      // start of a group or a late failure splitting it in two.
      const open = calls.some((row) => expanded.has(row.key));
      visible.push({
        kind: 'group',
        key: 'group-' + calls[0]!.key,
        calls,
        expanded: open,
      });
      if (open) {
        for (const row of calls) {
          expanded.add(row.key);
          visible.push(row);
        }
      }
    }
    calls = [];
  }
  for (const row of rows) {
    if (
      row.kind === 'tool' &&
      row.call &&
      !row.results.some((result) => result.isError)
    ) {
      calls.push(row);
    } else {
      if (calls.length) flush();
      visible.push(row);
    }
  }
  flush();
  return visible;
}
