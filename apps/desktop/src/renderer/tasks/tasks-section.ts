import { ArchiveAfter } from '@ariadne/contracts';
import { el } from '../dom.ts';
import { latestAnswer } from '../latest-answer.ts';
import { createPicker } from '../picker/picker.ts';
import type { SettingsSection } from '../settings/settings-section.ts';

const label = 'Archive done tasks after';
const anchor = 'archive-done-tasks';
export const tasksSection: SettingsSection = {
  id: 'tasks',
  label: 'Tasks',
  group: 'Apps',
  description:
    'Archived tasks leave lists. Find them with Ctrl+K and open one to restore it.',
  settings: [{ label, anchor, keywords: ['completed', 'finished', 'restore'] }],
  mount(root, { api, connected, onError }) {
    const picker = createPicker({
      className: 'field',
      choices: [
        { value: 'week', text: '1 week' },
        { value: 'month', text: '1 month' },
        { value: 'quarter', text: '3 months' },
        { value: 'never', text: 'Never' },
      ],
    });
    picker.id = anchor;
    picker.disabled = true;
    root.append(
      el(
        'div',
        { className: 'settings-field' },
        el('label', { htmlFor: anchor, textContent: label }),
        picker,
      ),
    );
    const answers = latestAnswer();
    let shown = false;
    function showValue(value: ArchiveAfter) {
      picker.value = value;
      picker.disabled = false;
    }
    function load() {
      answers.drop();
      picker.disabled = true;
      if (!shown || !connected()) return;
      const mine = answers.ask();
      api.call('tasks.archiveAfter', {}).then(
        (value) => {
          if (!mine.stale()) showValue(value);
        },
        (error: unknown) => {
          if (!mine.stale()) onError(error);
        },
      );
    }
    api.onHostEvent((event) => {
      if (shown && connected() && event.event === 'tasks.archiveAfterChanged') {
        answers.drop();
        showValue(event.data.after);
      }
    });
    picker.addEventListener('change', () => {
      const mine = answers.ask();
      api
        .call('tasks.setArchiveAfter', {
          after: ArchiveAfter.parse(picker.value),
        })
        .then(
          (value) => {
            if (!mine.stale()) showValue(value);
          },
          (error: unknown) => {
            onError(error);
            if (!mine.stale()) load();
          },
        );
    });
    return {
      show() {
        shown = true;
        load();
      },
      hide() {
        shown = false;
        answers.drop();
      },
      setConnected: load,
    };
  },
};
