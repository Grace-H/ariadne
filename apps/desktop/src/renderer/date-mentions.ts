import { DateMention, localDay } from '@ariadne/contracts';
import {
  insertDateMention,
  type DateTools,
  type Editor,
} from '@ariadne/editor';
import { createDatePicker } from './date-picker/date-picker.ts';
import { button, el, uniqueId } from './dom.ts';
import { modalDialog, setOthersInert } from './modal.ts';
import { clockOf, reminderAt } from './reminder-at/reminder-at.ts';
import { createChoiceMenu } from './suggest-menu.ts';
import { readDay } from './task-words/read-task-words.ts';
import { createTimeField } from './time-field/time-field.ts';

export function createDateTools(current: () => Editor | undefined): DateTools {
  const root = el('ul', { hidden: true, id: uniqueId('date-menu') });
  document.body.append(root);
  const menu = createChoiceMenu<string>({
    root,
    label: 'Mention a date',
    choices(query) {
      const day = readDay(query, new Date());
      return day && DateMention.safeParse({ day }).success ? [day] : [];
    },
    row: (day) => ({ text: day, hint: 'Mention date' }),
    choose(day, { range }) {
      const editor = current();
      if (editor?.isEditable) insertDateMention(editor, range, day);
    },
  });
  return { menu, edit: (date, save) => editDate(date, save, current()) };
}

function editDate(
  date: DateMention,
  save: (next: DateMention) => void,
  editor: Editor | undefined,
) {
  const title = el('h2', {
    id: uniqueId('date-title'),
    className: 'dialog-title',
    textContent: 'Date and reminder',
  });
  const day = createDatePicker({
    label: 'Mention date',
    value: date.day,
    clearable: false,
    className: 'field',
  });
  const time = createTimeField({
    label: 'Reminder time',
    value: date.time ?? '',
  });
  const finish = (next?: DateMention) => {
    if (!dialog.isConnected) return;
    day.close();
    setOthersInert(dialog, false);
    dialog.remove();
    if (next) save(next);
    if (editor && !editor.isDestroyed) editor.commands.focus();
  };
  const apply = () => {
    time.check();
    if (!time.reportValidity()) return;
    const at = reminderAt(day.value, time.value);
    if (
      at &&
      (at.getTime() <= Date.now() ||
        localDay(at) !== day.value ||
        clockOf(at) !== time.value)
    ) {
      time.setCustomValidity('Choose a future date and time.');
      time.reportValidity();
      time.focus();
      return;
    }
    finish({ day: day.value, time: time.value || undefined });
  };
  const actions = el('div', { className: 'dialog-actions' });
  if (date.time)
    actions.append(button('Remove reminder', () => finish({ day: day.value })));
  actions.append(
    button('Cancel', () => finish()),
    button('Save', apply, { className: 'primary' }),
  );
  const dialog = modalDialog(
    title.id,
    title,
    day,
    el('label', {}, 'Remind me at (optional) ', time),
    actions,
  );
  day.addEventListener('change', () => time.check());
  dialog.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || day.open) return;
    if (event.key === 'Escape') finish();
    else if (event.key === 'Enter' && event.target === time) apply();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  document.body.append(dialog);
  dialog.hidden = false;
  setOthersInert(dialog, true);
  time.focus();
  time.select();
  return () => finish();
}
