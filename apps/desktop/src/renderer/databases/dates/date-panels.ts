import {
  DateCalendar,
  type CalendarModel,
  type DateCalendarOptions,
} from '../../date-views/calendar.ts';
import {
  isPlaced,
  type DatedItem,
  type DateLook,
} from '../../date-views/dated-item.ts';
import { DateTimeline } from '../../date-views/timeline.ts';
import { windowStart } from '../../date-views/timeline-scale.ts';
import {
  createUndatedList,
  type UndatedList,
} from '../../date-views/undated-list.ts';
import { el, uniqueId } from '../../dom.ts';
import type { ShownDays } from './shown-days.ts';

/** The two date layouts share one No date list and one route back to a focused item. */
export class DatePanels {
  readonly element = el('div', { className: 'calendar-body db-dates-body' });
  #calendar: DateCalendar;
  #timeline: DateTimeline;
  #undated: UndatedList;
  constructor(
    options: DateCalendarOptions & { allDated: string; ended(): void },
  ) {
    this.#calendar = new DateCalendar(options);
    this.#timeline = new DateTimeline(options);
    this.#undated = createUndatedList({
      ...options,
      id: uniqueId('db-undated-title'),
    });
    this.element.append(
      this.#calendar.element,
      this.#timeline.element,
      this.#undated.element,
    );
  }
  get busy() {
    return this.#timeline.busy;
  }
  draw(
    { layout, settings, anchor }: ShownDays,
    items: readonly DatedItem[],
    look: DateLook,
    events?: CalendarModel['events'],
  ) {
    const calendar = layout === 'calendar';
    this.#calendar.element.hidden = !calendar;
    this.#timeline.element.hidden = calendar;
    if (calendar) {
      this.#timeline.clear();
      this.#calendar.draw({
        items,
        range: settings.calendarRange,
        anchor,
        look,
        ...(events ? { events } : {}),
      });
    } else {
      this.#calendar.clear();
      const zoom = settings.timelineZoom;
      this.#timeline.draw({
        items: items.filter(isPlaced),
        anchor,
        start: windowStart(anchor, zoom),
        zoom,
        look,
      });
    }
    this.#undated.draw(
      items.filter((i) => !isPlaced(i)),
      look,
    );
  }
  reveal(key: string) {
    if (key.startsWith('nd|')) return this.#undated.reveal(key);
    if (key.startsWith('tl|')) return this.#timeline.reveal(key);
    return this.#calendar.reveal(key);
  }
  clear() {
    this.#calendar.clear();
    this.#timeline.clear();
    this.#undated.clear();
  }
  dispose() {
    this.#calendar.clear();
    this.#timeline.dispose();
    this.#undated.dispose();
  }
}
