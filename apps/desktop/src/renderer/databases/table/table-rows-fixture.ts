import type { DatabaseRow, Page } from '@ariadne/contracts';
import { TableRows } from './table-rows.ts';

const DB = '00000000-0000-4000-8000-000000000001';
const MINUTES = '10000000-0000-4000-8000-000000000001';
const id = (n: number) =>
  `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const page = (pageId: string, parentId: string | null, n: number): Page => ({
  id: pageId,
  parentId,
  title: `Row ${n}`,
  icon: '',
  position: n,
  isTemplate: false,
  isDatabase: parentId === null,
  archivedAt: null,
  projectId: null,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
});

const row = (rowId: string, n: number): DatabaseRow => ({
  id: rowId,
  title: `Row ${n}`,
  values: { [MINUTES]: n },
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
  createdBy: 'user',
  editedBy: 'user',
});

export async function loadTable(count: number) {
  const database = page(DB, null, 0);
  const pages = [
    database,
    ...Array.from({ length: count }, (_, n) => page(id(n), DB, n)),
  ];
  const rows = new TableRows({
    api: {
      call: (() =>
        Promise.resolve({
          properties: [
            {
              id: MINUTES,
              databaseId: DB,
              name: 'Minutes',
              type: 'number',
              options: {},
            },
          ],
          rows: pages.slice(1).map((p, n) => row(p.id, n)),
        })) as never,
      onHostEvent: () => () => {},
    },
    showError: (error) => {
      throw error;
    },
    changed: () => {},
  });
  rows.show(database, pages);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { rows, database, pages, minutes: MINUTES };
}
