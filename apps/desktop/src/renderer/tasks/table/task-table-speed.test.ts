// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { typicalMsAsync } from '../../../../../../test-fixtures/timing.ts';
import { LAYOUT_KEY } from '../tasks-context.ts';
import { setup, task } from '../tasks-test-setup.ts';

describe('task table', () => {
  it('keeps the first draw of 10,000 tasks across 20 projects quick', async () => {
    const fields = Array.from({ length: 60 }, (_, i) => ({
      name: `Field ${i}`,
      type: 'text' as const,
      choices: [],
      id: crypto.randomUUID(),
      projectId: `project-${Math.floor(i / 3)}`,
    }));
    let reads = 0;
    const tasks = Array.from({ length: 10_000 }, (_, i) => ({
      ...task(`Task ${i}`, i % 3 ? 'todo' : 'doing', i),
      projectId: `project-${i % 20}`,
      get fieldValues() {
        reads++;
        return { [fields[(i % 20) * 3]!.id]: 'Lee' };
      },
    }));
    const ms = await typicalMsAsync(async () => {
      reads = 0;
      const t = setup(tasks, new Map([[LAYOUT_KEY, 'table']]));
      t.setFields(fields);
      await t.view.show();
      expect(
        t.root
          .querySelector('.task-db-table table')!
          .getAttribute('aria-rowcount'),
      ).toBe('10001');
      expect(
        t.root.querySelector('.task-db-table tbody .db-title')?.textContent,
      ).toBe('Task 1');
      t.view.hide();
    });
    // happy-dom also builds the whole Tasks view and its menus. Bound the
    // work independently of its speed: only drawn rows need field values.
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThan(100);
    // The read count above is the regression guard (the slow draw read every
    // task); this bound is only a backstop for a gross slowdown.
    expect(ms).toBeLessThan(400);
  });
});
