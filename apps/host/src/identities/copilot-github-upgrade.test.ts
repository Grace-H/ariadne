import { identityConnection } from '@ariadne/contracts';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { openWorkspace } from '../workspace.ts';

it('keeps the Copilot account of every identity from before "Same as GitHub account"', () => {
  const dir = mkdtempSync(join(tmpdir(), 'copilot-github-upgrade-'));
  try {
    const file = join(dir, 'workspace.db');
    openDatabase(file).close();
    // Identities as an older version left them: Copilot on the computer's
    // sign-in (the column's default), one of them with a GitHub login.
    const raw = new Database(file);
    const insert = raw.prepare(
      `INSERT INTO identities (id, name, claude, codex, gemini, github, created_at)
       VALUES (?, ?, 'claude', 'codex', 'gemini', ?, ?)`,
    );
    const work = '00000000-0000-4000-8000-0000000000a2';
    // The first one was deleted long ago: no row is "the original".
    insert.run(work, 'Work', 'ada', '2020-01-02T00:00:00.000Z');
    insert.run(
      '00000000-0000-4000-8000-0000000000a3',
      'Studio',
      null,
      '2020-01-03T00:00:00.000Z',
    );
    raw.close();

    const database = openDatabase(file);
    try {
      const { identities } = openWorkspace(database.db, { dataFolder: dir });
      for (const one of identities.setup().identities) {
        expect(one.connections.copilot).toBe('copilot');
        expect(identityConnection(one, 'copilot')).toBe('copilot');
      }
      // Adding a login later does not move an identity off what it used.
      identities.update('00000000-0000-4000-8000-0000000000a3', {
        git: { github: 'test-user' },
      });
      expect(identities.resolve(work).connections.copilot).toBe('copilot');
      expect(
        identities.resolve('00000000-0000-4000-8000-0000000000a3').connections
          .copilot,
      ).toBe('copilot');
      // A new identity is the one that starts on its GitHub account.
      const added = identities
        .add('New')
        .identities.find((one) => one.name === 'New')!;
      identities.update(added.id, { git: { github: 'linus' } });
      expect(identities.resolve(added.id).connections.copilot).toBe('github');
    } finally {
      database.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
