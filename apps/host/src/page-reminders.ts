import { DateMention, localDay, PAGE_CONTENT_FIELD } from '@ariadne/contracts';
import * as Y from 'yjs';
import { and, eq } from 'drizzle-orm';
import type { WorkspaceDb } from './db/index.ts';
import { pageReminders } from './db/page-reminders-schema.ts';

/**
 * Collects reminders inside the page save transaction. Keeps delivery state
 * across unrelated edits, including moves of a chip within a page.
 *
 * A time already past when its chip arrives (an agent's Markdown link, an
 * import, a duplicated or restored page, a chip put back by undo) is stored
 * as taken: only a time that passes while the chip is on the page notifies.
 * Removing a chip and undoing it therefore never repeats a notice, though a
 * time edited away and back before it passed is armed again.
 */
export function indexReminders(
  tx: Pick<WorkspaceDb, 'select' | 'insert' | 'delete'>,
  id: string,
  doc: Y.Doc,
  now: Date,
): void {
  const due = new Set<string>();
  for (const node of doc
    .getXmlFragment(PAGE_CONTENT_FIELD)
    .createTreeWalker(() => true)) {
    if (!(node instanceof Y.XmlElement) || node.nodeName !== 'dateMention')
      continue;
    const date = DateMention.safeParse(node.getAttributes()).data;
    if (date?.time) due.add(date.day + 'T' + date.time);
  }
  const before = tx
    .select({ due: pageReminders.due })
    .from(pageReminders)
    .where(eq(pageReminders.pageId, id))
    .all();
  for (const { due: time } of before) {
    if (!due.delete(time))
      tx.delete(pageReminders)
        .where(and(eq(pageReminders.pageId, id), eq(pageReminders.due, time)))
        .run();
  }
  const today = minute(now);
  for (const time of due)
    tx.insert(pageReminders)
      .values({ pageId: id, due: time, taken: time <= today })
      .run();
}

const pending = `FROM page_reminders r JOIN live_pages p ON p.id = r.page_id
 WHERE r.taken = 0 AND r.due <= ? AND p.is_template = 0`;

/** The host's local minute, `YYYY-MM-DDTHH:MM`, as reminders are stored. */
function minute(now: Date): string {
  return localDay(now) + 'T' + now.toTimeString().slice(0, 5);
}

export function remindersDue(db: WorkspaceDb, now: Date): boolean {
  return !!db.$client
    .prepare('SELECT 1 ' + pending + ' LIMIT 1')
    .get(minute(now));
}

/** A sleeping desktop catches up on reconnect. Other clients see only
 * reminders this one did not already take. */
export function takePageReminders(db: WorkspaceDb, now: Date) {
  return db.transaction(() => {
    const rows = db.$client
      .prepare(
        'SELECT p.id,p.title,r.due ' + pending + ' ORDER BY r.due LIMIT 100',
      )
      .all(minute(now)) as { id: string; title: string; due: string }[];
    const take = db.$client.prepare(
      'UPDATE page_reminders SET taken=1 WHERE page_id=? AND due=?',
    );
    for (const row of rows) take.run(row.id, row.due);
    return rows;
  });
}
