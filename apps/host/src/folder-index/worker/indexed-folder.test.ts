import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_RULES } from '../../project-files/left-out.ts';
import { IndexFile } from './index-file.ts';
import { IndexedFolder } from './indexed-folder.ts';

let scratch: string;
let now: number;
let folder: IndexedFolder;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'ariadne-indexed-'));
  mkdirSync(join(scratch, 'notes'));
  for (let at = 0; at < 120; at++)
    writeFileSync(join(scratch, 'notes', `${at}.md`), `Note ${at} lantern`);
  now = 10_000;
  folder = new IndexedFolder({
    folder: join(scratch, 'notes'),
    file: join(scratch, 'index.sqlite'),
    pauseMs: 0,
    now: () => now,
    watch: undefined,
    quietMs: 0,
    freshMs: 1000,
    requestCheck: () => {},
    rules: NO_RULES,
  });
});

afterEach(async () => {
  await folder.close({ deleteFile: true });
  rmSync(scratch, { recursive: true, force: true });
});

describe('IndexedFolder', () => {
  it('asks for no check while one runs, and counts freshness from its end', async () => {
    expect(folder.isStale(1000)).toBe(true);
    const checking = folder.check();
    // A first read of several minutes.
    now = 300_000;
    expect(folder.isStale(1000)).toBe(false);
    await checking;
    expect(folder.state()).toMatchObject({ state: 'ready', files: 120 });
    expect(folder.isStale(1000)).toBe(false);
    now += 1000;
    expect(folder.isStale(1000)).toBe(true);
  });

  it('keeps the files it read when a read stops part way', async () => {
    const checking = folder.check();
    // Stops once a few files are read, before the first rest, so they
    // are still in the open transaction.
    const read = () => {
      const state = folder.state();
      return state.state === 'reading' ? state.read : 0;
    };
    while (read() < 5) await new Promise((resolve) => setImmediate(resolve));
    await folder.close({ deleteFile: false });
    await checking;
    const index = new IndexFile(join(scratch, 'index.sqlite'));
    try {
      const { files } = index.counts();
      expect(files).toBeGreaterThanOrEqual(4);
      expect(files).toBeLessThan(50);
    } finally {
      index.close();
    }
  });

  it('waits `freshMs` from the end of a long read before a whole check a watch asks for', async () => {
    await folder.close({ deleteFile: true });
    let onChange: ((name: string | undefined) => void) | undefined;
    const requested: number[] = [];
    folder = new IndexedFolder({
      folder: join(scratch, 'notes'),
      file: join(scratch, 'index.sqlite'),
      pauseMs: 0,
      now: () => now,
      watch: ({ onChange: change }) => {
        onChange = change;
        return { close: () => {} };
      },
      quietMs: 0,
      freshMs: 60_000,
      requestCheck: () => requested.push(now),
      rules: NO_RULES,
    });
    const checking = folder.check();
    // A first read of several minutes, and a file made near its end.
    now += 300_000;
    await checking;
    writeFileSync(join(scratch, 'notes', 'new.md'), 'A new lantern');
    onChange?.('new.md');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(requested).toEqual([]);
  });

  it('reads the folder whole soon after an ignore file changes', async () => {
    await folder.close({ deleteFile: true });
    let onChange: ((name: string | undefined) => void) | undefined;
    let requested = 0;
    folder = new IndexedFolder({
      folder: join(scratch, 'notes'),
      file: join(scratch, 'index.sqlite'),
      pauseMs: 0,
      now: () => now,
      watch: ({ onChange: change }) => {
        onChange = change;
        return { close: () => {} };
      },
      quietMs: 0,
      freshMs: 0,
      requestCheck: () => requested++,
      rules: NO_RULES,
    });
    await folder.check();
    onChange?.('3.md');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requested).toBe(0);
    writeFileSync(join(scratch, 'notes', '.gitignore'), '3.md\n');
    onChange?.('.gitignore');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requested).toBe(1);
  });

  it('never drops files or reads as complete from a listing that was cut short', async () => {
    await folder.close({ deleteFile: true });
    const options = {
      folder: join(scratch, 'notes'),
      file: join(scratch, 'index.sqlite'),
      pauseMs: 0,
      now: () => now,
      watch: undefined,
      quietMs: 0,
      freshMs: 1000,
      requestCheck: () => {},
      rules: NO_RULES,
    };
    // A first read that is cut short is not complete.
    // Exactly as many files as the limit is a whole listing.
    folder = new IndexedFolder({ ...options, maxFiles: 120 });
    await folder.check();
    expect(folder.state()).not.toHaveProperty('partial');
    await folder.close({ deleteFile: true });
    folder = new IndexedFolder({ ...options, maxFiles: 3 });
    await folder.check();
    expect(folder.state()).toMatchObject({
      state: 'ready',
      files: 3,
      partial: true,
    });
    const index = new IndexFile(options.file);
    try {
      expect(index.complete).toBe(false);
    } finally {
      index.close();
    }
    await folder.close({ deleteFile: false });
    // A whole read completes it; a later cut one keeps what the whole read found.
    folder = new IndexedFolder(options);
    await folder.check();
    expect(folder.state()).toMatchObject({ state: 'ready', files: 120 });
    await folder.close({ deleteFile: false });
    folder = new IndexedFolder({ ...options, maxFiles: 3 });
    await folder.check();
    expect(folder.state()).toMatchObject({
      state: 'ready',
      files: 120,
      partial: true,
    });
  });
});
