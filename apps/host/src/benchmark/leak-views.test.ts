import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROTATING_PAGES } from './parts/pages.ts';
import {
  LEAK_EXEMPT,
  LEAK_VIEWS,
  MEASURED_ROUNDS,
  PAGES_PER_ROUND,
  roundItem,
  roundPages,
  WARM_UP_ROUNDS,
} from './leak-views.ts';

const RENDERER = join(import.meta.dirname, '../../../desktop/src/renderer');

/** A view spec written out as `MainViewSpec = {` or `MainViewPlugin = { spec: {`. */
const SPEC =
  /Main(?:ViewSpec|ViewPlugin) = \{\s*(?:spec: \{\s*)?name: '([^']+)'/g;

/** Every view's name registered in the renderer's source. */
function registeredViews(sources: readonly string[]): string[] {
  return sources.flatMap((source) =>
    [...source.matchAll(SPEC)].map((match) => match[1]!),
  );
}

/** What the tour and its exemptions don't hold, of `registered`. */
function uncovered(registered: readonly string[]): string[] {
  const covered = new Set([
    ...LEAK_VIEWS.map((v) => v.name),
    ...Object.keys(LEAK_EXEMPT),
  ]);
  return registered.filter((name) => !covered.has(name));
}

const sources = globSync('**/*.ts', {
  cwd: RENDERER,
  exclude: ['**/*.test.ts'],
}).map((file) => readFileSync(join(RENDERER, file), 'utf8'));

describe('leak tour views', () => {
  const registered = registeredViews(sources);

  it('finds the views the app registers', () => {
    expect(registered).toEqual(
      expect.arrayContaining([
        'home',
        'runs',
        'needs-you',
        'upcoming',
        'browser',
        'usage',
      ]),
    );
  });

  it('finds every plugin that views.ts lists, and the built-in ones', () => {
    const list = readFileSync(join(RENDERER, 'views.ts'), 'utf8')
      .split('VIEW_PLUGINS')[1]!
      .match(/\b\w+View\b/g)!;
    const plugins = new Set(list.filter((id) => id !== 'galleryView'));
    // Plugins, the gallery, and the built-in specs: home, runs, chat, mail,
    // calendar and settings. A regex that stops matching one fails here.
    expect(registered).toHaveLength(plugins.size + 1 + 6);
  });

  it('visits every registered view or says why it does not', () => {
    expect(uncovered(registered)).toEqual([]);
  });

  it('fails for a view that is neither visited nor exempt', () => {
    expect(uncovered([...registered, 'extra'])).toEqual(['extra']);
    expect(
      uncovered(
        registeredViews([
          "export const extra: MainViewPlugin = {\n  spec: {\n    name: 'extra',",
        ]),
      ),
    ).toEqual(['extra']);
  });

  it('exempts only views that exist, and never one it also visits', () => {
    for (const name of Object.keys(LEAK_EXEMPT))
      expect(registered).toContain(name);
    for (const { name } of LEAK_VIEWS)
      expect(LEAK_EXEMPT).not.toHaveProperty(name);
  });
});

describe('rotating data (#1481)', () => {
  it('seeds a page for every round of the tour', () => {
    expect(ROTATING_PAGES).toBeGreaterThanOrEqual(
      (WARM_UP_ROUNDS + MEASURED_ROUNDS) * PAGES_PER_ROUND,
    );
  });

  const titles = Array.from({ length: 48 }, (_, at) => `Page ${at}`);

  it('gives every round pages no other round opens', () => {
    const opened = Array.from({ length: 24 }, (_, at) =>
      roundPages(titles, at),
    ).flat();
    expect(opened).toHaveLength(24 * PAGES_PER_ROUND);
    expect(new Set(opened).size).toBe(opened.length);
  });

  it('fails when the workspace has too few pages for the rounds', () => {
    expect(() => roundPages(titles, 24)).toThrow(/distinct pages/);
  });

  it('opens another row each round and wraps over the rows shown', () => {
    expect([0, 1, 2, 3, 4].map((at) => roundItem(3, at))).toEqual([
      0, 1, 2, 0, 1,
    ]);
    expect(roundItem(0, 5)).toBe(0);
  });

  it('names a row for the views that list items', () => {
    expect(LEAK_VIEWS.filter((view) => view.item).map((v) => v.name)).toEqual([
      'runs',
      'chat',
      'mail',
    ]);
  });
});
