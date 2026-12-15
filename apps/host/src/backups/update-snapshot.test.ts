import Database from 'better-sqlite3';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenedDatabase } from '../db/index.ts';
import { NewerWorkspaceError } from '../db/schema-version.ts';
import { migrationsBefore } from '../test-migrations.ts';
import { openHostDatabase } from './host-database.ts';
import { setAsideFolder, stagedRestorePath } from './restore.ts';
import { lastRestore } from './restore-holds.ts';
import { updateSnapshotFolder } from './update-snapshot.ts';

/**
 * Build 446 and build 447 of #1420: 0095 rebuilt `conversation_search`
 * without the `body` column that build 446's search read as snippet column 2.
 */
const NEWER_TAG = '0095_conversation_message_search';
const OLDER_TAG = '0094_usage_slices_source_fill';
const OLDER = '0.1.445';
const OLD = '0.1.446';
const NEW = '0.1.447';

let dir: string;
let databasePath: string;
let oldMigrations: string;
let olderMigrations: string;
const opened: OpenedDatabase[] = [];

beforeEach(() => {
  // The host logs what it put back, and why it could not.
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  dir = mkdtempSync(join(tmpdir(), 'ariadne-update-snapshot-'));
  mkdirSync(join(dir, 'data'));
  databasePath = join(dir, 'data', 'workspace.sqlite');
  oldMigrations = migrationsBefore(join(dir, 'old'), NEWER_TAG);
  olderMigrations = migrationsBefore(join(dir, 'older'), OLDER_TAG);
});

afterEach(() => {
  for (const database of opened.splice(0)) database.close();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** Starts build 445, 446 or 447 (or a development build) on the workspace, the way the host does. */
function start(
  version: typeof OLDER | typeof OLD | typeof NEW | undefined,
  migrationsFolder = version === OLD
    ? oldMigrations
    : version === OLDER
      ? olderMigrations
      : undefined,
): OpenedDatabase {
  const database = openHostDatabase({
    databasePath,
    version,
    ...(migrationsFolder ? { migrationsFolder } : {}),
  });
  opened.push(database);
  return database;
}

function close(database: OpenedDatabase): void {
  database.close();
  opened.splice(opened.indexOf(database), 1);
}

function addConversation(database: OpenedDatabase, title: string): void {
  const id = `c-${title}`;
  database.db.$client
    .prepare(
      `INSERT INTO conversations (id, title, created_at, updated_at)
       VALUES (?, ?, '2026-12-14T10:00:00.000Z', '2026-12-14T10:00:00.000Z')`,
    )
    .run(id, title);
  database.db.$client
    .prepare(
      `INSERT INTO conversation_messages (conversation_id, role, text, at)
       VALUES (?, 'user', ?, '2026-12-14T10:00:00.000Z')`,
    )
    .run(id, `Notes about ${title}`);
}

function titles(sqlite: Database.Database): string[] {
  return sqlite
    .prepare('SELECT title FROM conversations ORDER BY title')
    .pluck()
    .all() as string[];
}

/** Build 446's conversation search, which read the `body` column. */
function oldSearch(database: OpenedDatabase, word: string): unknown[] {
  return database.db.$client
    .prepare(
      `SELECT conversation_id, snippet(conversation_search, 2, '[', ']', '…', 8)
       FROM conversation_search WHERE conversation_search MATCH ?`,
    )
    .all(word);
}

function snapshots(): string[] {
  const folder = updateSnapshotFolder(databasePath);
  return existsSync(folder) ? readdirSync(folder) : [];
}

function setAsideCopies(): string[] {
  return readdirSync(setAsideFolder(databasePath)).filter((name) =>
    name.endsWith('.sqlite'),
  );
}

/** Build 446 kept a workspace, then build 447 migrated it and was tried. */
function failedTrial(): void {
  const old = start(OLD);
  addConversation(old, 'Weaving');
  close(old);
  const trial = start(NEW);
  // Work done on build 447 before its window failed to start.
  addConversation(trial, 'Trial');
  close(trial);
}

describe('a rollback after a failed update (#1420)', () => {
  it('keeps a checked copy before the newer build migrates', () => {
    const old = start(OLD);
    addConversation(old, 'Weaving');
    close(old);
    start(NEW);

    const [copy] = snapshots();
    expect(snapshots()).toHaveLength(1);
    const sqlite = new Database(
      join(updateSnapshotFolder(databasePath), copy ?? ''),
      { readonly: true },
    );
    try {
      expect(titles(sqlite)).toEqual(['Weaving']);
      expect(
        sqlite
          .prepare('SELECT count(*) FROM __drizzle_migrations')
          .pluck()
          .get(),
      ).toBe(95);
    } finally {
      sqlite.close();
    }
  });

  it('puts the copy back for the older build and keeps the trial’s work aside', () => {
    failedTrial();

    const back = start(OLD);
    expect(titles(back.db.$client)).toEqual(['Weaving']);
    // Build 446's search reads the workspace it knows again.
    expect(oldSearch(back, 'weaving')).toHaveLength(1);
    expect(lastRestore(back.db)?.name).toBe(
      'the copy made before the update to build 447',
    );
    expect(snapshots()).toEqual([]);

    const [kept] = setAsideCopies();
    expect(setAsideCopies()).toHaveLength(1);
    const trialWork = new Database(
      join(setAsideFolder(databasePath), kept ?? ''),
      { readonly: true },
    );
    try {
      expect(titles(trialWork)).toEqual(['Trial', 'Weaving']);
    } finally {
      trialWork.close();
    }
  });

  it('migrates the put-back copy again when the update is tried once more', () => {
    failedTrial();
    close(start(OLD));

    const again = start(NEW);
    expect(titles(again.db.$client)).toEqual(['Weaving']);
    expect(snapshots()).toHaveLength(1);
  });

  it('refuses a workspace from a newer build when no copy can go back', () => {
    close(start(NEW));
    expect(snapshots()).toEqual([]);

    expect(() => start(OLD)).toThrow(NewerWorkspaceError);
  });

  it('refuses rather than put back a copy older than a day', () => {
    failedTrial();
    const folder = updateSnapshotFolder(databasePath);
    const [copy] = snapshots();
    renameSync(
      join(folder, copy ?? ''),
      join(folder, 'workspace-2026-01-01T00-00-00.sqlite'),
    );

    expect(() => start(OLD)).toThrow(NewerWorkspaceError);
    const sqlite = new Database(databasePath, { readonly: true });
    try {
      // Left as it was, for the newer build to open.
      expect(titles(sqlite)).toEqual(['Trial', 'Weaving']);
    } finally {
      sqlite.close();
    }
  });

  it('refuses rather than put back a damaged copy', () => {
    failedTrial();
    const [copy] = snapshots();
    writeFileSync(join(updateSnapshotFolder(databasePath), copy ?? ''), 'x');

    expect(() => start(OLD)).toThrow(NewerWorkspaceError);
  });

  it('keeps no new copy when there is nothing to migrate', () => {
    failedTrial();
    const before = snapshots();
    close(start(NEW));
    expect(snapshots()).toEqual(before);
  });

  it('still updates when no copy can be made', () => {
    const old = start(OLD);
    addConversation(old, 'Weaving');
    close(old);
    // A file where the folder should be.
    writeFileSync(updateSnapshotFolder(databasePath), '');

    const updated = start(NEW);
    expect(titles(updated.db.$client)).toEqual(['Weaving']);
  });

  it('still puts back a copy whose time is ahead of a clock set back', () => {
    failedTrial();
    const folder = updateSnapshotFolder(databasePath);
    const [copy] = snapshots();
    renameSync(
      join(folder, copy ?? ''),
      join(folder, 'workspace-2099-01-01T00-00-00.sqlite'),
    );

    expect(titles(start(OLD).db.$client)).toEqual(['Weaving']);
  });

  it('refuses a rollback past a copy made for a later update', () => {
    // 445 → 446 keeps a copy at 445; 446 → 447 replaces it with one at 446.
    close(start(OLDER));
    close(start(OLD));
    close(start(NEW));

    expect(() => start(OLDER)).toThrow(NewerWorkspaceError);
    expect(snapshots()).toHaveLength(1);
  });

  it('drops the copy from before an update once a backup is restored', () => {
    close(start(OLD));
    close(start(NEW));
    expect(snapshots()).toHaveLength(1);
    copyFileSync(databasePath, stagedRestorePath(databasePath));

    close(start(NEW));
    expect(snapshots()).toEqual([]);
  });

  it('keeps no copy and puts none back on a development build', () => {
    close(start(undefined, oldMigrations));
    close(start(undefined));
    expect(snapshots()).toEqual([]);

    expect(() => start(undefined, oldMigrations)).toThrow(NewerWorkspaceError);
  });
});
