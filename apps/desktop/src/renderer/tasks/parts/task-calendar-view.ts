import {
  layoutDates,
  DEFAULT_VIEW_SETTINGS,
  type Property,
} from '@ariadne/contracts';
import {
  createCalendarLayer,
  eventItem,
} from '../../calendars/calendar-layer.ts';
import {
  DatePanels,
  createDatesHead,
  itemKey,
  shownTitle,
  showsDay,
  turned,
  type DateChange,
  type ShownDays,
} from '../../databases/date-parts.ts';
import { type DateViewHooks } from '../../date-views/dated-item.ts';
import { calendarWeeks } from '../../date-views/days.ts';
import { ItemDrag } from '../../date-views/item-drag.ts';
import { el } from '../../dom.ts';
import type { ShowNotice } from '../../notice.ts';
import { createPicker } from '../../picker/picker.ts';
import { TASK_MOVE_HINT } from '../task-calendar.ts';
import { TaskDates } from './task-dates.ts';
import type { TasksContext } from '../tasks-context.ts';

type Settings = NonNullable<TasksContext['dates']>;

function taskDateNavigation(context: TasksContext) {
  let anchor = context.today();

  const shown = (): ShownDays => ({
    layout: context.layout === 'timeline' ? 'timeline' : 'calendar',
    anchor,
    settings: context.dates ?? DEFAULT_VIEW_SETTINGS,
  });
  function set(change: Partial<Settings>) {
    context.dates = {
      dateBy: null,
      ...shown().settings,
      ...context.dates,
      ...change,
    };
    context.remember();
    context.render();
  }
  const head = createDatesHead({
    go(delta) {
      anchor = turned(shown(), delta, context.today());
      context.render();
      context.announce(shownTitle(shown()));
    },
    setRange: (calendarRange) => set({ calendarRange }),
    setZoom: (timelineZoom) => set({ timelineZoom }),
  });
  const picker = createPicker({
    className: 'field small task-date-by',
    label: 'Show tasks by',
  });
  picker.addEventListener('change', () => set({ dateBy: picker.value }));

  return {
    shown,
    head,
    picker,
    turn(day: string, week = false) {
      anchor = day;
      if (week) set({ calendarRange: 'week' });
      else context.render();
    },
  };
}

function taskHooks(
  context: TasksContext,
  dates: TaskDates,
  change: (id: string, edit: DateChange, byKey: boolean) => void,
): DateViewHooks {
  return {
    open: (id) => context.run(context.openTask(id)),
    key(id, event) {
      if (event.key === 'Delete' && !event.altKey && !event.shiftKey) {
        change(id, { kind: 'clear' }, true);
        return true;
      }
      return false;
    },
    move: (id, day, key) => change(id, { kind: 'move', day }, key),
    resize: (id, edge, day, key) =>
      change(id, { kind: 'resize', edge, day }, key),
    clear: (id) => change(id, { kind: 'clear' }, false),
    decorate: (item, row, open) => dates.decorate(item, row, open),
  };
}

function calendarEvents(
  layer: ReturnType<typeof createCalendarLayer>,
  shown: ShownDays,
) {
  if (shown.layout === 'timeline') {
    layer.close();
    return undefined;
  }
  const events = layer.render(
    calendarWeeks(shown.anchor, shown.settings.calendarRange).flat(),
  );
  return new Map(
    [...events].map(([day, list]) => [
      day,
      list.map((event) => () => eventItem(event)),
    ]),
  );
}

function moveHint(context: TasksContext, property: Property, movable: boolean) {
  if (!movable)
    return context.offline
      ? 'Reconnect to change dates.'
      : property.name + ' is set automatically.';
  if (context.layout === 'calendar') return TASK_MOVE_HINT;
  const move = 'Drag a bar or press Alt and an arrow key to move a task.';
  return property.id === 'due'
    ? move
    : move +
        ' Drag either end to resize, or press Alt+Shift+Left or Right to change the end.';
}

export function createTaskCalendar(
  context: TasksContext,
  drawWaiting: () => void,
  notify?: ShowNotice,
) {
  const element = el('div', { className: 'task-calendar' });
  const hint = el('p', {
    id: 'task-calendar-hint',
    className: 'task-board-hint',
  });
  const drag = new ItemDrag(element, drawWaiting);
  const dates = new TaskDates(context, notify);
  let stop: (() => void) | undefined;
  const { shown, head, picker, turn } = taskDateNavigation(context);
  const layer = createCalendarLayer({
    api: context.api,
    onError: context.onError,
    changed: () => context.render(),
    openPage: (id) => context.openPage(id),
  });
  function change(id: string, edit: DateChange, byKey: boolean) {
    const day = dates.change(id, edit);
    if (day === undefined) return;
    if (day && !showsDay(shown(), day)) {
      turn(day);
    }
    if (byKey) {
      const key = itemKey(shown(), { id, start: day, end: day });
      if (!reveal(key) && day && context.layout === 'calendar')
        showWeek(day, key);
    }
  }
  const hooks = taskHooks(context, dates, change);
  function showWeek(day: string, key: string | undefined) {
    turn(day, true);
    if (key) reveal(key);
    else context.focusKey('calendar:month');
  }
  const panels = new DatePanels({
    idPrefix: 'task-day',
    hooks,
    drag,
    showWeek,
    ended: drawWaiting,
    allDated: 'Every task shown has a date.',
  });
  element.append(...head.elements, layer.legend, hint, panels.element);
  layer.follow(panels.element);
  function reveal(key: string) {
    const target = panels.reveal(key);
    target?.focus();
    return Boolean(target);
  }
  function close() {
    stop?.();
    stop = undefined;
    layer.close();
  }
  function render() {
    const { layout } = context;
    element.hidden = !layoutDates(layout);
    if (element.hidden) {
      if (dates.items.length || stop) {
        close();
        panels.clear();
        dates.clear();
      }
      return;
    }
    stop ??= drag.follow();

    head.render(shown());
    const active = head.elements.find((h) => !h.hidden);
    if (active && picker.parentElement !== active) active.append(picker);
    const { items, property } = dates.read(picker);
    const look = {
      today: context.today(),
      hint: hint.id,
      movable: dates.movable,
      resizable: property.id !== 'due',
    };
    const monthOrWeek = layout === 'calendar';
    layer.legend.hidden = !monthOrWeek;
    const events = calendarEvents(layer, shown());
    hint.textContent = moveHint(context, property, look.movable);
    panels.draw(shown(), items, look, events);
  }
  return {
    element,
    render,
    dialogs: layer.dialogs,
    close,
    focusTask(id: string) {
      const item = dates.items.find((item) => item.id === id);
      return item && reveal(itemKey(shown(), item));
    },
    // Like the task list, keep one mounted view while hidden. The next
    // show can use it immediately while the host refreshes all the tasks.
    resume() {
      drag.stray();
      if (layoutDates(context.layout)) stop ??= drag.follow();
    },
    get dragging() {
      return drag.dragged?.id ?? (panels.busy ? 'timeline' : undefined);
    },
  };
}
