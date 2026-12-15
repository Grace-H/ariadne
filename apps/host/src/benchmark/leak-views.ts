// The views the window leak tour opens each round (#1481), by their sidebar
// row, and the views it leaves out with the reason. `leak-views.test.ts`
// checks the two against the views the app registers, so a new view has to
// join the tour or say why it is not in it.

/** A view the leak tour opens: its sidebar row and what shows when it is open. */
export interface LeakView {
  name: string;
  click: string;
  ready: string;
}

/** Views opened each round, in the order the tour visits them. */
export const LEAK_VIEWS: readonly LeakView[] = [
  { name: 'tasks', click: '#open-tasks', ready: '#tasks li.task' },
  { name: 'runs', click: '#open-runs', ready: '#runs .runs-item' },
  { name: 'chat', click: '#open-chat', ready: '#chat .chat-item' },
  { name: 'mail', click: '#open-mail', ready: '#mail .mail-item' },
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
