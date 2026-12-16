import { describe, expect, it } from 'vitest';
import { taskFilter } from './task-query.ts';
import { DEFAULT_VIEW_FILTERS } from './saved-views.ts';

describe('taskFilter', () => {
  it('keeps a colon inside a legacy custom-field value', () => {
    const filter = taskFilter({
      ...DEFAULT_VIEW_FILTERS,
      field: 'field:abc=Release: 2.0',
    });
    expect(filter.items).toContainEqual({
      property: 'abc',
      operator: 'is',
      value: 'Release: 2.0',
    });
  });
});
