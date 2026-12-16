import { MAX_DATABASE_VIEWS } from '@ariadne/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArtifactStore } from '../artifacts/store.ts';
import { CommentStore } from '../comments.ts';
import { Databases } from '../databases/databases.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { AGENT_ORIGIN } from '../origins.ts';
import { PageStore } from '../pages.ts';
import { TaskStore } from '../tasks/store.ts';
import { recordChanges, Undo, type NewChange } from './changes.ts';
import { offered, ToolGate } from './tools.ts';
import { undoChange } from './undo.ts';

let database: OpenedDatabase;
let pages: PageStore;
let databases: Databases;
let recorded: NewChange[];
let client: Client;
let recipes: string;
let stores: Parameters<typeof undoChange>[0];

beforeEach(async () => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  databases = new Databases(database.db, pages);
  const tasks = new TaskStore(database.db);
  const artifacts = new ArtifactStore(database.db);
  const comments = new CommentStore(database.db);
  stores = { db: database.db, pages, databases, tasks, artifacts, comments };
  recorded = [];
  const server = workspaceServer({
    pages,
    databases,
    tasks,
    around: recordChanges(stores, (change) => recorded.push(change)),
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
  recipes = pages.create(null, 'Recipes').id;
  pages.setDatabase(recipes, true);
  databases.rows.addProperty(recipes, { name: 'Minutes', type: 'number' });
  databases.rows.addProperty(recipes, { name: 'ID', type: 'id' });
});
afterEach(async () => {
  await client.close();
  pages.flushHistory();
  database.close();
});

const call = (name: string, args: Record<string, unknown>) =>
  client.callTool({ name, arguments: args });

function undoLast(): void {
  const change = recorded.at(-1);
  if (!change) throw new Error('Nothing recorded');
  void undoChange(stores, { targetId: change.ref.id, undo: change.undo });
}

const idOf = (title: string) =>
  pages.list().find((p) => p.title === title)?.id ?? '';
const minutes = () =>
  databases.table(recipes).properties.find((p) => p.name === 'Minutes');
const valueOf = (row: string) =>
  databases.rows.row(row)?.values[minutes()?.id ?? ''];

describe('the assistant’s database changes', () => {
  it('may read databases and change rows and properties', () => {
    for (const name of [
      'list_databases',
      'get_database',
      'query_database',
      'update_view',
      'move_view',
      'delete_view',
      'duplicate_view',
      'duplicate_rows',
      'duplicate_property',
      'move_property',
      'create_view',
      'add_rows',
      'update_rows',
      'add_property',
      'change_property',
      'delete_property',
      'create_template',
      'add_row_from_template',
      'set_default_template',
      'duplicate_database',
      'import_csv',
      'export_csv',
    ]) {
      expect(offered(name)).toBe(true);
      expect(new ToolGate().refusal(name, {})).toBeUndefined();
    }
  });

  it('applies the page write restrictions to the named database', () => {
    const gate = new ToolGate([recipes]);
    expect(
      gate.refusal('delete_view', { database_id: recipes, view: 'Table' }),
    ).toContain('Memory');
  });

  it('changes only the requested view settings, broadcasts them and protects later edits', async () => {
    const vegan = databases.rows.addProperty(recipes, {
      name: 'Vegan',
      type: 'checkbox',
    });
    const original = databases.views.list(recipes)[0]!;
    const before = databases.views.update(original.id, {
      settings: { ...original.settings, wrap: true },
    });
    const events: string[] = [];
    databases.onViewsChange(({ views }) => events.push(views[0]!.name));
    const target = { database_id: recipes, view: original.id };
    await call('update_view', {
      ...target,
      name: 'Quick',
      layout: 'board',
      group_by: 'Vegan',
      hide: ['ID'],
      filter: {
        join: 'and',
        items: [{ property: 'Minutes', operator: 'less_than', value: 30 }],
      },
      sorts: [{ property: 'Minutes', direction: 'descending' }],
    });
    const changed = databases.views.list(recipes)[0]!;
    expect(changed.settings).toMatchObject({
      layout: 'board',
      groupBy: vegan.id,
      wrap: true,
      hidden: [databases.propertiesOf(recipes)[1]!.id],
      filter: { items: [{ property: minutes()?.id, value: 30 }] },
      sorts: [{ property: minutes()?.id, direction: 'descending' }],
    });
    const undo = Undo.parse(JSON.parse(JSON.stringify(recorded.at(-1)?.undo)));
    void undoChange(stores, { targetId: recipes, undo });
    expect(databases.views.list(recipes)).toEqual([before]);
    expect(events).toEqual(['Quick', 'Table']);
    await call('update_view', { ...target, name: 'Changed' });
    databases.views.update(original.id, { name: 'Later' });
    expect(undoLast).toThrow(/changed since/);
    expect(databases.views.list(recipes)[0]?.name).toBe('Later');
  });

  it('keeps omitted settings and clears only those explicitly reset', async () => {
    databases.rows.addProperty(recipes, { name: 'Vegan', type: 'checkbox' });
    const target = { database_id: recipes, view: 'Table' };
    await call('update_view', {
      ...target,
      layout: 'list',
      group_by: 'Vegan',
      hide: ['Minutes'],
      filter: {
        join: 'and',
        items: [{ property: 'Vegan', operator: 'is', value: true }],
      },
      sorts: [{ property: 'Minutes' }],
    });
    const settings = () => databases.views.list(recipes)[0]!.settings;
    const saved = settings();
    expect(saved.sorts).toHaveLength(1);
    await call('update_view', { ...target, name: 'Recipes' });
    expect(settings()).toEqual(saved);
    await call('update_view', {
      ...target,
      view: 'Recipes',
      group_by: null,
      filter: { join: 'and', items: [] },
      hide: [],
      sorts: [],
    });
    expect(settings()).toEqual({
      ...saved,
      groupBy: null,
      filter: { join: 'and', items: [] },
      hidden: [],
      sorts: [],
    });
  });

  it('copies, moves and restores tabs with their ids and settings and refuses the last deletion', async () => {
    const target = { database_id: recipes, view: 'Table' };
    const list = () => databases.views.list(recipes);
    await call('delete_view', target);
    expect(recorded).toEqual([]);
    await call('create_view', {
      database_id: recipes,
      name: 'Cards',
      layout: 'gallery',
      hide: ['ID'],
    });
    const initial = list();
    expect(initial).toHaveLength(2);
    await call('duplicate_view', { ...target, view: 'Cards' });
    expect(list()[2]?.settings).toEqual(initial[1]?.settings);
    undoLast();
    expect(list()).toEqual(initial);
    const moved = await call('move_view', { ...target, to: 1 });
    expect(JSON.stringify(moved)).toMatch(
      /Moved Table to index 1\. Views now: Cards, Table/,
    );
    expect(list()).toEqual([...initial].reverse());
    databases.views.move(initial[1]!.id, 1);
    expect(undoLast).toThrow(/reordered since/);
    databases.views.move(initial[1]!.id, 0);
    undoLast();
    expect(list()).toEqual(initial);
    await call('delete_view', { ...target, view: 'Cards' });
    expect(list()).toEqual([initial[0]]);
    undoLast();
    expect(list()).toEqual(initial);
    await call('delete_view', { ...target, view: 'Cards' });
    while (list().length < MAX_DATABASE_VIEWS)
      databases.views.create(recipes, { name: `Extra ${list().length}` });
    expect(undoLast).toThrow(/Delete one first/);
    expect(list()).toHaveLength(MAX_DATABASE_VIEWS);
  });

  it('refuses ambiguous names and invalid groups without changing the saved view', async () => {
    databases.views.create(recipes, { name: 'Table' });
    const before = databases.views.list(recipes);
    const target = { database_id: recipes, view: 'table' };
    await call('delete_view', target);
    await call('update_view', {
      ...target,
      view: before[0]!.id,
      name: 'Bad',
      group_by: 'Minutes',
    });
    expect(databases.views.list(recipes)).toEqual(before);
    expect(recorded).toEqual([]);
  });

  it('copies only rows in this database and takes back only the copies', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [{ title: 'Soup', properties: { Minutes: 45 } }, { title: 'Tea' }],
    });
    const soup = idOf('Soup');
    const tea = idOf('Tea');
    const copy = (ids: string[]) =>
      call('duplicate_rows', { database_id: recipes, ids });
    await copy([soup, pages.create(null, 'Other').id]);
    expect(databases.table(recipes).rows).toHaveLength(2);
    await copy([soup, tea]);
    const rows = databases.table(recipes).rows;
    expect(rows).toHaveLength(4);
    expect(valueOf(rows[1]!.id)).toBe(45);
    undoLast();
    expect(databases.table(recipes).rows.map((r) => r.id)).toEqual([soup, tea]);
  });

  it('moves and copies properties live, keeping later edits to copied values', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [{ title: 'Soup', properties: { Minutes: 45 } }],
    });
    const events: string[] = [];
    databases.onChange(({ databaseId, rows, origin }) => {
      if (rows === null && origin === AGENT_ORIGIN) events.push(databaseId);
    });
    const properties = () => databases.propertiesOf(recipes);
    const initial = properties();
    const target = { database_id: recipes, property: 'Minutes' };
    await call('move_property', { ...target, to: 1 });
    expect(properties()).toEqual([...initial].reverse());
    undoLast();
    await call('duplicate_property', target);
    const soup = idOf('Soup');
    expect(databases.rows.row(soup)?.values[properties()[1]!.id]).toBe(45);
    undoLast();
    expect(properties()).toEqual(initial);
    expect(events).toEqual([recipes, recipes, recipes, recipes]);
    await call('duplicate_property', target);
    const id = properties()[1]!.id;
    databases.rows.setValue(soup, id, 55);
    expect(() => undoLast()).toThrow(/changed since/);
    expect(databases.rows.row(soup)?.values[id]).toBe(55);
  });

  it('takes back rows it added', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [{ title: 'Soup' }, { title: 'Salad' }],
    });
    expect(recorded.map((c) => [c.summary, c.ref.title])).toEqual([
      ['Added 2 rows to', 'Recipes'],
    ]);
    undoLast();
    expect(idOf('Soup')).toBe('');
    expect(idOf('Salad')).toBe('');
  });

  it('takes back templates, rows from them and the default it chose', async () => {
    await call('create_template', {
      database_id: recipes,
      title: 'Weeknight',
      make_default: true,
    });
    const template = idOf('Weeknight');
    await call('add_row_from_template', { database_id: recipes });
    expect(recorded.map((c) => [c.summary, c.ref.title])).toEqual([
      ['Added a row template to', 'Recipes'],
      ['Added 1 row to', 'Recipes'],
    ]);
    undoLast();
    expect(databases.table(recipes).rows).toEqual([]);

    await call('set_default_template', {
      database_id: recipes,
      template: null,
    });
    expect(recorded.at(-1)?.summary).toBe('Changed the default template of');
    undoLast();
    expect(databases.templates.list(recipes).defaultId).toBe(template);

    await call('create_template', { database_id: recipes, title: 'Party' });
    undoLast();
    expect(idOf('Party')).toBe('');
    expect(idOf('Weeknight')).toBe(template);
  });

  it('takes back a database it duplicated', async () => {
    await call('add_rows', { database_id: recipes, rows: [{ title: 'Soup' }] });
    await call('duplicate_database', { id: recipes, with_rows: true });
    const copy = idOf('Recipes copy');
    expect(recorded.at(-1)).toMatchObject({
      summary: 'Duplicated Recipes as',
      ref: { id: copy, title: 'Recipes copy' },
    });
    undoLast();
    expect(idOf('Recipes copy')).toBe('');
    expect(databases.table(recipes).rows.map((r) => r.title)).toEqual(['Soup']);
  });

  it('warns before importing a wide CSV and waits for confirmation', async () => {
    const args = { title: 'Wide', csv: 'Title' + ',field'.repeat(140) };
    const answer = await call('import_csv', args);
    expect(JSON.stringify(answer)).toContain(
      'This file has 140 columns after the title. The first 100 become properties. 40 are left out.',
    );
    expect(idOf('Wide')).toBe('');
    expect(recorded).toHaveLength(0);
    await call('import_csv', { ...args, allow_column_loss: true });
    expect(databases.table(idOf('Wide')).properties).toHaveLength(100);
  });

  it('imports a CSV as a database, reads it back, and takes it back', async () => {
    const answer = await call('import_csv', {
      title: 'Teas',
      csv: 'Tea,Minutes,Kind\nSencha,2,Green\nAssam,4,Black\nGyokuro,2,Green\nDarjeeling,3,Black\n',
    });
    expect(JSON.stringify(answer)).toContain(
      'with 4 rows. Columns: Minutes (number), Kind (select).',
    );
    const teas = idOf('Teas');
    expect(recorded.at(-1)).toMatchObject({
      summary: 'Imported a CSV as',
      ref: { id: teas, title: 'Teas' },
    });
    const csv = await call('export_csv', { id: teas });
    expect(JSON.stringify(csv)).toContain(
      'Title,Minutes,Kind\\r\\nSencha,2,Green',
    );

    undoLast();
    expect(idOf('Teas')).toBe('');
  });

  it('takes back values it set, but not those changed since', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [
        { title: 'Soup', properties: { Minutes: 45 } },
        { title: 'Salad', properties: { Minutes: 10 } },
      ],
    });
    const [soup, salad] = [idOf('Soup'), idOf('Salad')];
    await call('update_rows', {
      rows: [
        { id: soup, title: 'Hot soup', properties: { Minutes: 50 } },
        { id: salad, properties: { Minutes: 12 } },
      ],
    });
    expect(recorded.at(-1)?.summary).toBe('Changed 2 rows of');
    // The user changes the salad again meanwhile.
    databases.rows.setValue(salad, minutes()?.id ?? '', 15);
    undoLast();
    expect(valueOf(soup)).toBe(45);
    expect(pages.list().find((p) => p.id === soup)?.title).toBe('Soup');
    expect(valueOf(salad)).toBe(15);
  });

  it('takes back a property added, changed or deleted', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [{ title: 'Soup', properties: { Minutes: 45 } }],
    });
    const soup = idOf('Soup');
    await call('add_property', {
      database_id: recipes,
      name: 'Vegan',
      type: 'checkbox',
    });
    expect(recorded.at(-1)?.summary).toBe('Added the property Vegan to');
    undoLast();
    expect(databases.table(recipes).properties.map((p) => p.name)).toEqual([
      'Minutes',
      'ID',
    ]);

    await call('change_property', {
      database_id: recipes,
      property: 'Minutes',
      name: 'Time',
    });
    undoLast();
    expect(minutes()?.name).toBe('Minutes');

    await call('change_property', {
      database_id: recipes,
      property: 'Minutes',
      type: 'checkbox',
    });
    expect(valueOf(soup)).toBe(true);
    undoLast();
    expect(minutes()?.type).toBe('number');
    expect(valueOf(soup)).toBe(45);

    await call('delete_property', {
      database_id: recipes,
      property: 'Minutes',
    });
    expect(recorded.at(-1)?.summary).toBe('Deleted the property Minutes from');
    expect(minutes()).toBeUndefined();
    undoLast();
    expect(valueOf(soup)).toBe(45);
    // A second undo finds it back already.
    undoLast();
    expect(valueOf(soup)).toBe(45);
  });

  it('keeps values written since when it takes back a retype', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [
        { title: 'Soup', properties: { Minutes: 45 } },
        { title: 'Salad' },
      ],
    });
    const [soup, salad] = [idOf('Soup'), idOf('Salad')];
    await call('change_property', {
      database_id: recipes,
      property: 'Minutes',
      type: 'text',
    });
    const id = minutes()?.id ?? '';
    databases.rows.setValue(soup, id, '50');
    databases.rows.setValue(salad, id, '10');
    undoLast();
    expect(minutes()?.type).toBe('number');
    expect(valueOf(soup)).toBe(50);
    expect(valueOf(salad)).toBe(10);
  });

  it('refuses to delete an added property people filled in since', async () => {
    await call('add_rows', { database_id: recipes, rows: [{ title: 'Soup' }] });
    await call('add_property', {
      database_id: recipes,
      name: 'Notes',
      type: 'text',
    });
    const notes = databases
      .table(recipes)
      .properties.find((p) => p.name === 'Notes');
    databases.rows.setValue(idOf('Soup'), notes?.id ?? '', 'Salty');
    expect(() => undoLast()).toThrow(/has values now/);
    expect(databases.rows.row(idOf('Soup'))?.values[notes?.id ?? '']).toBe(
      'Salty',
    );
  });

  it('takes a formula change back to the earlier words, unless changed again', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [{ title: 'Soup', properties: { Minutes: 45 } }],
    });
    await call('add_property', {
      database_id: recipes,
      name: 'Double',
      type: 'formula',
      formula: 'prop("Minutes") * 2',
    });
    const expression = () =>
      databases.table(recipes).properties.find((p) => p.name === 'Double')
        ?.options.formula?.expression;
    await call('change_property', {
      database_id: recipes,
      property: 'Double',
      formula: 'prop("Minutes") * 3',
    });
    expect(expression()).toBe('prop("Minutes") * 3');
    undoLast();
    expect(expression()).toBe('prop("Minutes") * 2');

    await call('change_property', {
      database_id: recipes,
      property: 'Double',
      formula: 'prop("Minutes") * 3',
    });
    const mine = databases
      .table(recipes)
      .properties.find((p) => p.name === 'Double');
    databases.properties.change(mine?.id ?? '', {
      formula: 'prop("Minutes") * 4',
    });
    undoLast();
    expect(expression()).toBe('prop("Minutes") * 4');
  });

  it('takes back values that front matter set, beside the text', async () => {
    await call('add_rows', {
      database_id: recipes,
      rows: [{ title: 'Soup', properties: { Minutes: 45 } }],
    });
    const soup = idOf('Soup');
    await call('append_to_page', {
      id: soup,
      markdown: '---\nMinutes: 50\n---\nServe hot.',
    });
    expect(recorded.slice(-2).map((c) => c.summary)).toEqual([
      'Added to',
      'Changed 1 row of',
    ]);
    expect(valueOf(soup)).toBe(50);
    undoLast();
    expect(valueOf(soup)).toBe(45);
  });
});

it('reads the saved properties and undoes both parts of a row version restore', async () => {
  await call('add_rows', {
    database_id: recipes,
    rows: [{ title: 'Soup', properties: { Minutes: 45 } }],
  });
  const id = idOf('Soup');
  const version = pages.keepVersion(id)!;
  await call('append_to_page', {
    id,
    markdown: '---\nMinutes: 50\n---\nServe hot.',
  });
  const args = { id, version_id: version.id };
  expect((await call('page_history', args)).content).toMatchObject([
    { text: expect.stringContaining('Minutes: 45') },
  ]);
  await call('restore_page_version', args);
  expect(valueOf(id)).toBe(45);
  expect(recorded.slice(-2).map((c) => c.undo.kind)).toEqual([
    'page-edited',
    'rows-updated',
  ]);
  undoLast();
  recorded.pop();
  undoLast();
  expect(valueOf(id)).toBe(50);
  expect((await call('read_page', { id })).content).toMatchObject([
    { text: expect.stringContaining('Serve hot.') },
  ]);
});
