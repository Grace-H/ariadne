import type { AgentRun, MailNew } from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { mailScheduled } from '../db/mail-schema.ts';
import { projects } from '../db/projects-schema.ts';
import { runSchedules } from '../db/schedules-schema.ts';
import { MailLaterClock } from '../mail/later-clock.ts';
import { MailSchedule } from '../mail/scheduled.ts';
import { scheduleFeature } from '../runs/schedule-rpc.ts';
import { Backups } from './backups.ts';
import { chooseAndStart } from '../test-fixtures/backups-start.ts';
import {
  holdRestoredWork,
  RESTORED_MAIL,
  RESTORED_SCHEDULE,
} from './restore-holds.ts';
import { RestoreState } from './restore-state.ts';
import { applyStagedRestore, setAsideFolder } from './restore.ts';

/** The daily run and the mail are due at 11:00 UTC on 12 December. */
const DUE = '2026-12-12T11:00:00.000Z';
const TOMORROW = '2026-12-13T11:00:00.000Z';
const BACKUP = 'ariadne-2026-12-12.sqlite';

let dir: string;
let folder: string;
let databasePath: string;
let database: OpenedDatabase;
let clock: Date;
let restoreState: RestoreState;
let backups: Backups;
/** What went out: mail subjects and schedule prompts, in order. */
let effects: string[];

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  dir = mkdtempSync(join(tmpdir(), 'ariadne-holds-'));
  folder = join(dir, 'nas');
  mkdirSync(folder);
  databasePath = join(dir, 'data', 'workspace.sqlite');
  clock = new Date('2026-12-12T09:00:00.000Z');
  effects = [];
  open();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await backups.close();
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function open(): void {
  database = openDatabase(databasePath);
  restoreState = new RestoreState();
  backups = new Backups({
    db: database.db,
    busy: () => false,
    onChange: () => undefined,
    now: () => clock,
    restoreState,
  });
}

/** Restarts the host the way `startHost` does, holding restored work. */
async function restart(): Promise<void> {
  await backups.close();
  database.close();
  applyStagedRestore(databasePath, clock);
  open();
  holdRestoredWork(database.db, setAsideFolder(databasePath));
}

/** The host's senders, with stand-ins for SMTP and the agents. */
function senders() {
  const mail = new MailSchedule({
    db: database.db,
    mail: { canSend: () => true, notify: () => undefined },
    outbox: {
      sendNew: (sent: MailNew) => {
        effects.push(`mail: ${sent.subject}`);
        return Promise.resolve({ sentAt: clock.toISOString(), rejected: [] });
      },
      send: () => Promise.reject(new Error('Only new mail here')),
      snapshot: () => Promise.reject(new Error('Only new mail here')),
    },
    drafts: {
      save: () => Promise.reject(new Error('Not here')) as never,
      delete: () => true,
    },
    sentLater: () => undefined,
    now: () => clock,
  });
  const { scheduler, handlers } = scheduleFeature(
    {
      db: database.db,
      workspace: {
        projects: {
          get: () => ({ archivedAt: null }) as never,
          onChange: () => () => {},
        },
      },
      clients: { broadcast: () => undefined },
      restoreState,
    },
    {
      start: (schedule) => {
        effects.push(`run: ${schedule.prompt}`);
        return Promise.resolve({ id: `run-${effects.length}` } as AgentRun);
      },
    },
    { now: () => clock, timers: false },
  );
  const resume = (id: string) =>
    handlers['schedules.setPaused']({ id, paused: false }, undefined as never);
  const later = new MailLaterClock({
    snoozes: { wake: () => 0, settle: () => false, any: () => false },
    schedule: mail,
    syncedAt: () => null,
    changed: () => undefined,
    held: () => restoreState.active,
  });
  /** Two checks of each, as their timers would make them. */
  const tick = async () => {
    for (let i = 0; i < 2; i += 1) {
      await scheduler.check();
      await later.check();
    }
  };
  return { mail, resume, tick };
}

function scheduleMail(id: string, subject: string, at: string): void {
  database.db
    .insert(mailScheduled)
    .values({
      id,
      kind: 'new',
      answers: null,
      to: '["ana@example.com"]',
      cc: '[]',
      bcc: '[]',
      subject,
      text: 'Hello',
      sendAt: at,
      nextTry: at,
      createdAt: clock.toISOString(),
    })
    .run();
}

function seed(): void {
  const stamp = clock.toISOString();
  database.db
    .insert(projects)
    .values({
      id: 'p1',
      name: 'Home',
      position: 0,
      createdAt: stamp,
      updatedAt: stamp,
    })
    .run();
  database.db
    .insert(runSchedules)
    .values({
      id: 's1',
      projectId: 'p1',
      folder: null,
      prompt: 'Daily digest',
      harness: 'claude',
      model: null,
      permissionMode: 'ask',
      queue: false,
      repeat: 'daily',
      weekday: null,
      time: '11:00',
      nextRunAt: DUE,
      createdAt: stamp,
      updatedAt: stamp,
    })
    .run();
  scheduleMail('m-due', 'Due at eleven', DUE);
  scheduleMail('m-later', 'Tomorrow', TOMORROW);
  scheduleMail('m-sent-early', 'Sent early by hand', TOMORROW);
}

function mailRow(id: string) {
  return database.db
    .select()
    .from(mailScheduled)
    .where(eq(mailScheduled.id, id))
    .get();
}

function scheduleRow() {
  return database.db
    .select()
    .from(runSchedules)
    .where(eq(runSchedules.id, 's1'))
    .get();
}

describe('work a restore brings back', () => {
  it('waits for the user instead of going out a second time', async () => {
    seed();
    await chooseAndStart(backups, folder);
    await backups.backUpIfDue();

    // Noon: the daily run starts, the mail goes, and one is sent by hand.
    clock = new Date('2026-12-12T12:00:00.000Z');
    const live = senders();
    await live.tick();
    await live.mail.sendNow('m-sent-early');
    expect(effects).toEqual([
      'run: Daily digest',
      'mail: Due at eleven',
      'mail: Sent early by hand',
    ]);

    await backups.restore(BACKUP);
    await restart();
    effects = [];
    clock = new Date('2026-12-12T13:00:00.000Z');
    const restored = senders();
    await restored.tick();
    expect(effects).toEqual([]);

    // Held where the user looks: Mail's Scheduled list and Schedules.
    expect(mailRow('m-due')).toMatchObject({
      state: 'failed',
      nextTry: null,
      error: RESTORED_MAIL,
    });
    expect(mailRow('m-sent-early')).toMatchObject({ error: RESTORED_MAIL });
    expect(mailRow('m-later')).toMatchObject({
      state: 'waiting',
      nextTry: TOMORROW,
    });
    expect(scheduleRow()).toMatchObject({
      paused: true,
      nextRunAt: null,
      problem: RESTORED_SCHEDULE,
    });
    const status = await backups.status();
    expect(status.lastRestore).toEqual({
      name: BACKUP,
      at: '2026-12-12T12:00:00.000Z',
      heldMail: 2,
      heldSchedules: 1,
    });

    // The user looks, and sends one: exactly one effect.
    await restored.mail.sendNow('m-due');
    expect(effects).toEqual(['mail: Due at eleven']);
    // Resumed, the schedule waits for its next time.
    await restored.resume('s1');
    await restored.tick();
    expect(effects).toEqual(['mail: Due at eleven']);
    expect(scheduleRow()?.nextRunAt).toBe(TOMORROW);
  });

  it('holds only once, so a later start leaves the user’s choices alone', async () => {
    seed();
    await chooseAndStart(backups, folder);
    await backups.backUpIfDue();
    clock = new Date('2026-12-12T12:00:00.000Z');
    await backups.restore(BACKUP);
    await restart();
    await senders().resume('s1');
    // The next start of the same workspace.
    await backups.close();
    database.close();
    open();
    holdRestoredWork(database.db, setAsideFolder(databasePath));
    expect(scheduleRow()?.paused).toBe(false);
    expect((await backups.status()).lastRestore?.heldSchedules).toBe(1);
  });

  it('holds only what is due when the replaced workspace cannot be read', async () => {
    seed();
    await chooseAndStart(backups, folder);
    await backups.backUpIfDue();
    clock = new Date('2026-12-12T12:00:00.000Z');
    await backups.restore(BACKUP);
    await backups.close();
    database.close();
    applyStagedRestore(databasePath, clock);
    rmSync(setAsideFolder(databasePath), { recursive: true, force: true });
    open();
    holdRestoredWork(database.db, setAsideFolder(databasePath));
    expect(mailRow('m-due')?.error).toBe(RESTORED_MAIL);
    expect(mailRow('m-sent-early')?.state).toBe('waiting');
  });

  it('is no restore at a start without one', async () => {
    seed();
    holdRestoredWork(database.db, setAsideFolder(databasePath));
    expect((await backups.status()).lastRestore).toBeNull();
    expect(scheduleRow()?.paused).toBe(false);
  });
});

describe('one restore at a time', () => {
  it('refuses a second restore before the first is staged, and keeps it after', async () => {
    seed();
    await chooseAndStart(backups, folder);
    await backups.backUpIfDue();
    const first = backups.restore(BACKUP);
    await expect(backups.restore(BACKUP)).rejects.toThrow(
      'A restore is already under way',
    );
    expect(restoreState.active).toBe(true);
    await first;
    // Staged: the host restarts on it next, and nothing else may start.
    expect(restoreState.active).toBe(true);
    await expect(backups.restore(BACKUP)).rejects.toThrow(
      'A restore is already under way',
    );
    // Schedules and scheduled mail wait meanwhile.
    clock = new Date('2026-12-12T12:00:00.000Z');
    await senders().tick();
    expect(effects).toEqual([]);
  });

  it('lets go when a restore fails', async () => {
    await chooseAndStart(backups, folder);
    await expect(backups.restore('ariadne-2026-01-01.sqlite')).rejects.toThrow(
      'Could not read the backup',
    );
    expect(restoreState.active).toBe(false);
  });
});
