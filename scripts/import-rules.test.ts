import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
// Run through node: `.bin/depcruise` is a .cmd shim on Windows.
const depcruise = join(
  root,
  'node_modules',
  'dependency-cruiser',
  'bin',
  'dependency-cruiser.mjs',
);
const config = join(root, '.dependency-cruiser.cjs');

let scratch: string;

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** The rule names depcruise reports for `files`, in a tree that has `vitest` as a devDependency. */
function violations(files: Record<string, string>) {
  const tree = mkdtempSync(join(scratch, 'tree-'));
  write(
    join(tree, 'node_modules', 'vitest', 'package.json'),
    '{"name":"vitest","version":"1.0.0","main":"index.js"}',
  );
  write(join(tree, 'node_modules', 'vitest', 'index.js'), '');
  write(
    join(tree, 'node_modules', 'electron', 'package.json'),
    '{"name":"electron","version":"1.0.0","main":"index.js"}',
  );
  write(join(tree, 'node_modules', 'electron', 'index.js'), '');
  for (const [path, source] of Object.entries(files))
    write(join(tree, path), source);
  for (const dir of [
    'packages/contracts',
    'packages/editor',
    'packages/database',
    'apps/host',
    'apps/desktop',
  ])
    write(
      join(tree, dir, 'package.json'),
      '{"name":"x","version":"1.0.0","devDependencies":{"vitest":"1.0.0"}}',
    );
  write(join(tree, 'tsconfig.base.json'), '{"compilerOptions":{}}');
  const out = execFileSync(
    process.execPath,
    [
      depcruise,
      'apps',
      'packages',
      '--config',
      config,
      '--output-type',
      'json',
    ],
    { cwd: tree, encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  const result = JSON.parse(out) as {
    summary: { violations: { from: string; rule: { name: string } }[] };
  };
  return (path: string) =>
    result.summary.violations
      .filter((v) => v.from === path)
      .map((v) => v.rule.name);
}

// Run the CLI once for the whole fixture. Each test checks only its file.
const sources = [
  'packages/contracts/src/a.ts',
  'packages/editor/src/a.ts',
  'packages/database/src/a.ts',
  'apps/host/src/a.ts',
];
const tests = [
  'packages/editor/src/a.test.ts',
  'packages/contracts/src/test-fixtures/a.ts',
  'apps/host/src/a.test.ts',
];
const renderer = 'apps/desktop/src/renderer/a.ts';
const undeclared = 'packages/editor/src/undeclared.ts';
let rules: ReturnType<typeof violations>;

beforeAll(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'ariadne-import-rules-')));
  rules = violations({
    ...Object.fromEntries(
      [...sources, ...tests].map((path) => [path, "import 'vitest';\n"]),
    ),
    [renderer]: "import 'electron';\n",
    [undeclared]: "import 'electron';\n",
  });
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('no-dev-dependencies-in-code', () => {
  it.each(sources)('refuses a dev-only import in %s', (path) => {
    expect(rules(path)).toContain('no-dev-dependencies-in-code');
  });

  it.each(tests)('allows it in the test file %s', (path) => {
    expect(rules(path)).not.toContain('no-dev-dependencies-in-code');
  });
});

describe('the other rules on npm packages', () => {
  it('keeps Electron out of the renderer', () => {
    expect(rules(renderer)).toContain('renderer-has-no-electron');
  });

  it('refuses a package its own package.json does not list', () => {
    expect(rules(undeclared)).toContain('no-undeclared-dependencies');
  });
});
