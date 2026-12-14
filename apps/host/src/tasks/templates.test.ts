import { toMarkdown } from '../markdown/write.ts';
import { TaskTemplateDraft } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore, type TaskChange } from './store.ts';

let database: OpenedDatabase;
let tasks: TaskStore;
let projects: ProjectStore;
let changes: TaskChange[];
let game: string;

beforeEach(() => {
  database = openDatabase(':memory:');
  tasks = new TaskStore(database.db);
  projects = new ProjectStore(database.db, new PageStore(database.db), tasks);
  game = projects.create('Game').id;
  changes = [];
  tasks.onChange((change) => changes.push(change));
});
afterEach(() => database.close());

describe('project task templates', () => {
  it('copies the defaults, Markdown and independent unchecked items into each new task', () => {
    const label = tasks.createLabel('Bug');
    const field = tasks.fields.create(
      { projectId: game, name: 'Points', type: 'number', choices: [] },
      'app',
    );
    const draft = TaskTemplateDraft.parse({
      projectId: game,
      name: 'Bug report',
      prefix: 'Bug: ',
      description: '**Steps**',
      checklist: ['Reproduce', 'Fix'],
      labels: [label.id],
      priority: 'high',
      status: 'doing',
      fieldValues: { [field.id]: 0 },
    });
    const saved = tasks.templates.save(draft);
    const first = tasks.templates.apply(game, saved.id, 'Crash', 'app').task;
    expect(first).toMatchObject({
      title: 'Bug: Crash',
      projectId: game,
      labels: [label.id],
      priority: 'high',
      status: 'doing',
      fieldValues: { [field.id]: 0 },
    });
    expect(tasks.readDescription(first.id, toMarkdown)).toBe(
      '**Steps**\n\n- [ ] Reproduce\n- [ ] Fix',
    );
    tasks.templates.save(
      { ...draft, prefix: 'Fix ', checklist: ['Verify'] },
      saved.id,
    );
    const second = tasks.templates.apply(
      game,
      saved.id,
      'scrolling',
      'app',
    ).task;
    expect(second.title).toBe('Fix scrolling');
    expect(tasks.readDescription(second.id, toMarkdown)).toContain(
      '- [ ] Verify',
    );
    expect(tasks.readDescription(first.id, toMarkdown)).toContain(
      '- [ ] Reproduce',
    );
  });
  it('keeps duplicates independent and rejects another project’s references', () => {
    const other = projects.create('Other').id;
    const draft = TaskTemplateDraft.parse({ projectId: game, name: 'Release' });
    const saved = tasks.templates.save(draft);
    const copy = tasks.templates.save({ ...draft, name: 'Hotfix' });
    expect(tasks.templates.list(other)).toEqual([]);
    expect(() => tasks.templates.apply(other, saved.id, '', 'app')).toThrow();
    expect(() =>
      tasks.templates.save({ ...draft, projectId: other }, saved.id),
    ).toThrow();
    expect(tasks.templates.delete(other, saved.id)).toBe(false);
    expect(tasks.templates.delete(game, saved.id)).toBe(true);
    expect(tasks.templates.list(game)).toEqual([copy]);
    expect(() => tasks.templates.save(draft, saved.id)).toThrow();
  });
  it('still applies after a label or field it names is deleted, and says what it left out', () => {
    const label = tasks.createLabel('Bug');
    const keep = tasks.createLabel('Keep');
    const gone = tasks.fields.create(
      { projectId: game, name: 'Points', type: 'number', choices: [] },
      'app',
    );
    const size = tasks.fields.create(
      { projectId: game, name: 'Size', type: 'choice', choices: ['S', 'M'] },
      'app',
    );
    const choice = tasks.fields
      .list()
      .find((f) => f.id === size.id)
      ?.choices.find((c) => c.name === 'M');
    const saved = tasks.templates.save(
      TaskTemplateDraft.parse({
        projectId: game,
        name: 'Bug',
        labels: [label.id, keep.id],
        fieldValues: { [gone.id]: 3, [size.id]: choice?.id },
      }),
    );
    tasks.deleteLabel(label.id);
    tasks.fields.delete(gone.id, 'app');
    tasks.fields.update(size.id, { choices: [{ name: 'Other' }] }, 'app');
    changes = [];
    const { task, skipped } = tasks.templates.apply(
      game,
      saved.id,
      'Crash',
      'app',
    );
    expect(task).toMatchObject({ title: 'Crash', labels: [keep.id] });
    expect(task.fieldValues).toEqual({});
    // One change, after the fields and description were written.
    expect(changes).toHaveLength(1);
    expect(skipped).toEqual([
      '1 deleted label(s)',
      'a deleted field',
      'Size, whose choices changed',
    ]);
  });
});
