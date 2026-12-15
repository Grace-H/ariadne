import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkManifest, listFiles, REQUIRED } from './packaged-files.mjs';

const good = [
  ...REQUIRED,
  'out/fonts/inter-latin-opsz-normal.woff2',
  'out/tray-dark.ico',
  'out/host/drizzle/0001_start.sql',
  'out/host/drizzle/meta/_journal.json',
  'out/host/node_modules/better-sqlite3/prebuilds/win32-x64.node',
  'out/host/node_modules/sqlite-vec-windows-x64/vec0.dll',
  'out/host/node_modules/node-pty/lib/index.js.map',
];

describe('packaged file list', () => {
  it('passes the files the app ships', () => {
    expect(checkManifest(good)).toEqual([]);
  });

  it.each([
    ['out/host/node_modules/node-pty/lib/terminal.test.js', 'a test file'],
    ['out/renderer.js.map', 'outside the allowlist'],
    ['out/host/main.mjs.map', 'outside the allowlist'],
    ['out/.env', 'an environment file'],
    [
      'out/host/node_modules/better-sqlite3/src/database.ts',
      'TypeScript source',
    ],
    ['out/signing.pem', 'a key or certificate'],
    ['src/main.ts', 'TypeScript source'],
    ['docs/vision.md', 'outside the allowlist'],
    ['out/host/node_modules/left-pad/index.js', 'does not list'],
    ['out/host/node_modules/better-sqlite3/.github/ci.yml', 'repository'],
    ['out/extra/notes.txt', 'outside the allowlist'],
  ])('refuses %s', (file, why) => {
    const problems = checkManifest([...good, file]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(why);
    expect(problems[0]).toContain(file);
  });

  it('allows type declarations in a package', () => {
    expect(
      checkManifest([
        ...good,
        'out/host/node_modules/onnxruntime-common/index.d.ts',
      ]),
    ).toEqual([]);
  });

  it('reports a missing required file', () => {
    expect(checkManifest(good.filter((f) => f !== 'out/main.js'))).toEqual([
      'missing: out/main.js',
    ]);
  });

  describe('from a folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'packaged-files-'));
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it('lists files with forward slashes, relative to the folder', () => {
      for (const file of ['package.json', 'out/host/main.mjs']) {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), '{}');
      }
      expect(listFiles(root)).toEqual(['out/host/main.mjs', 'package.json']);
    });
  });
});

describe('stricter rules', () => {
  it.each([
    'out/fonts/x.exe',
    'out/host/drizzle/x.js',
    'out/.ENV',
    'out/host/node_modules/node-pty/a.mts',
    'out/host/node_modules/node-pty/a.SPEC.js',
  ])('refuses %s', (file) => {
    expect(checkManifest([...good, file])).toHaveLength(1);
  });
});
