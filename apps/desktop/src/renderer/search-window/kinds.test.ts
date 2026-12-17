import { describe, expect, it } from 'vitest';
import {
  countText,
  kindOfTab,
  nextTab,
  tabCounts,
  tabOfKind,
} from './kinds.ts';

describe('kind tabs', () => {
  it('maps kinds to tabs, open tabs and sites to Browser', () => {
    expect(tabOfKind(undefined)).toBe('all');
    expect(tabOfKind('tab')).toBe('browser');
    expect(tabOfKind('web')).toBe('browser');
    expect(tabOfKind('event')).toBe('event');
    expect(kindOfTab('browser')).toBe('web');
    expect(kindOfTab('all')).toBeUndefined();
  });

  it('moves round the tabs in their order', () => {
    expect(nextTab('all', 1)).toBe('page');
    expect(nextTab('chat', 1)).toBe('mail');
    expect(nextTab('browser', 1)).toBe('all');
    expect(nextTab('all', -1)).toBe('browser');
  });

  it('counts each tab and All as their sum, past 500 as 500+', () => {
    expect(
      tabCounts({ page: 14, task: 9, tab: 2, site: 3, command: 4 }),
    ).toEqual({ all: 28, page: 14, task: 9, browser: 5 });
    expect(countText(38)).toBe('38');
    expect(countText(500)).toBe('500+');
  });
});
