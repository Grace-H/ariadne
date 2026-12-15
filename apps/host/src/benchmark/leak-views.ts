// The views the window leak tour opens each round (#1481), by their sidebar
// row, and the views it leaves out with the reason. `leak-views.test.ts`
// checks the two against the views the app registers, so a new view has to
// join the tour or say why it is not in it.

/** A view the leak tour opens: its sidebar row and what shows when it is open. */
export interface LeakView {
  name: string;
  click: string;
  ready: string;
  /** Its rows: each round opens another one, so per-item caches fill (#1481). */
  item?: string;
}

/** Views opened each round, in the order the tour visits them. */
export const LEAK_VIEWS: readonly LeakView[] = [
  { name: 'tasks', click: '#open-tasks', ready: '#tasks li.task' },
  {
    name: 'runs',
    click: '#open-runs',
    ready: '#runs .runs-item',
    item: '#runs .runs-item',
  },
  {
    name: 'chat',
    click: '#open-chat',
    ready: '#chat .chat-item',
    item: '#chat .chat-item',
  },
  {
    name: 'mail',
    click: '#open-mail',
    ready: '#mail .mail-item',
    item: '#mail .mail-item',
  },
  {
    name: 'calendar',
    click: '#open-calendar',
    ready: '#calendar .time-event',
  },
  { name: 'needs-you', click: '#open-needs-you', ready: '#needs-you' },
  { name: 'upcoming', click: '#open-upcoming', ready: '#upcoming' },
  { name: 'browser', click: '#open-browser', ready: '#browser' },
  { name: 'usage', click: '#open-usage', ready: '#usage' },
];

/** Views the tour leaves out, each with why. */
export const LEAK_EXEMPT: Readonly<Record<string, string>> = {
  home: 'every round ends on Home (goHome), so each visit to the others starts from it',
  settings:
    'opened by its own button, not a view row, and has no data of its own to grow',
  gallery: 'a development build only, with no sidebar row',
};

/** Pages each round opens that no other round does. */
export const PAGES_PER_ROUND = 2;

/** The pages round `round` opens, from titles no earlier round used. */
export function roundPages(titles: readonly string[], round: number): string[] {
  if (titles.length < (round + 1) * PAGES_PER_ROUND)
    throw new Error(
      `Round ${round + 1} needs ${(round + 1) * PAGES_PER_ROUND} distinct pages, the workspace has ${titles.length}`,
    );
  return titles.slice(round * PAGES_PER_ROUND, (round + 1) * PAGES_PER_ROUND);
}

/** Which of `count` rows round `round` opens: another each round, wrapping. */
export function roundItem(count: number, round: number): number {
  return count > 0 ? round % count : 0;
}

/** Rounds left out while caches fill, and rounds measured after them. */
export const WARM_UP_ROUNDS = 8;
export const MEASURED_ROUNDS = 16;
