import { HOST_CONNECTION_FILE } from '@ariadne/contracts';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { smokeHost } from './smoke.ts';

const MAIN = join(import.meta.dirname, '..', 'main.ts');

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ariadne-smoke-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** Runs a few lines of Node as the "host". */
function stub(code: string) {
  return { command: process.execPath, args: ['-e', code] };
}

describe('smoke check of a packaged host', { timeout: 30_000 }, () => {
  it('passes a host that starts, answers health and stops when asked', async () => {
    const data = join(dir, 'data');
    const result = await smokeHost({
      command: process.execPath,
      args: [MAIN],
      dataDir: data,
      env: { ARIADNE_SEMANTIC_SEARCH: 'off', ARIADNE_HOST_VERSION: '0.1.7' },
    });
    expect(result).toMatchObject({ ok: true, hostVersion: '0.1.7' });
    // Stopped cleanly: a host removes its connection file on shutdown.
    expect(existsSync(join(data, HOST_CONNECTION_FILE))).toBe(false);
  });

  // A real host that dies in startup: its migrations are missing.
  it('fails a host that exits during startup', async () => {
    const data = join(dir, 'data');
    const noMigrations = join(dir, 'no-migrations');
    mkdirSync(noMigrations);
    const result = await smokeHost({
      command: process.execPath,
      args: [MAIN],
      dataDir: data,
      env: {
        ARIADNE_SEMANTIC_SEARCH: 'off',
        ARIADNE_MIGRATIONS_DIR: noMigrations,
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe(
      'The host exited with code 1 before it was ready.',
    );
    expect(result.output).toContain('_journal.json');
  });

  // The case the old check let through (#1480): it only looked for the
  // database, which a host that dies in a migration leaves behind.
  it('fails a host that writes its database and exits', async () => {
    const result = await smokeHost({
      ...stub(
        `require('fs').writeFileSync(require('path').join(process.env.ARIADNE_DATA_DIR, 'workspace.sqlite'), '');` +
          `console.error('migration failed'); process.exit(1);`,
      ),
      dataDir: join(dir, 'data'),
    });
    expect(result).toEqual({
      ok: false,
      reason: 'The host exited with code 1 before it was ready.',
      output: 'migration failed\n',
    });
  });

  it('fails and stops a host that never publishes its connection file', async () => {
    const result = await smokeHost({
      ...stub(`console.log('waiting'); setInterval(() => {}, 1000);`),
      dataDir: join(dir, 'data'),
      timeoutMs: 500,
    });
    expect(result).toEqual({
      ok: false,
      reason: `The host published no ${HOST_CONNECTION_FILE} within 0.5 s.`,
      output: 'waiting\n',
    });
  });

  it('fails a host whose connection file leads nowhere', async () => {
    const result = await smokeHost({
      ...stub(
        `require('fs').writeFileSync(require('path').join(process.env.ARIADNE_DATA_DIR, 'host.json'),` +
          ` JSON.stringify({ url: 'ws://127.0.0.1:9', token: 'x'.repeat(32), pid: process.pid }));` +
          `setInterval(() => {}, 1000);`,
      ),
      dataDir: join(dir, 'data'),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(
      /^Could not reach the host at ws:\/\/127\.0\.0\.1:9/,
    );
  });

  it('fails when the host cannot be started at all', async () => {
    const result = await smokeHost({
      command: join(dir, 'no-such-program'),
      args: [],
      dataDir: join(dir, 'data'),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/^The host could not start \(/);
  });
});
