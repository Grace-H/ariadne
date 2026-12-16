// Existing calendar clients use these through the task module.
export {
  addDays,
  calendarTitle,
  calendarWeeks,
  dayName,
  inMonth,
  nudgedDate,
  shiftAnchor,
  toTime,
  weekdayNames,
} from '../date-views/days.ts';
export const CALENDAR_KEY = 'ariadne.tasks.calendar';
export const ZOOM_KEY = 'ariadne.tasks.zoom';
export const DATE_BY_KEY = 'ariadne.tasks.dateBy';

/** What a task on a calendar says about moving it, to screen readers too. */
export const TASK_MOVE_HINT =
  'Drag a task to another day, or press Alt and an arrow key on it to move it by a day or a week.';
