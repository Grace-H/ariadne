import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeCodex, said } from './codex-stand-in.ts';
import { CONTINUE_TEXT, type Timers } from './limits/limit-waits.ts';
import { continueOn } from './limits/continue-on.ts';
import { RunRecords } from './records/records.ts';
import {
  assistant,
  create,
  database,
  fakeClaude,
  folder,
  projectId,
  settled,
  until,
  usage,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

/** The runs' clock, which each test moves by hand. */
let clock = new Date();
const now = () => clock;
const later = (minutes: number) =>
  (clock = new Date(clock.getTime() + minutes * 60_000));
/** The timer never fires by itself: tests call `tick`. */
const NO_TIMERS: Timers = { set: () => undefined, clear: () => {} };

const rejected = (resetsAt: number) =>
  ({
    type: 'rate_limit_event',
    rate_limit_info: {
      status: 'rejected',
      rateLimitType: 'five_hour',
      utilization: 1,
      resetsAt: Math.floor(resetsAt / 1000),
    },
    uuid: '6c1d8a9e-2f4b-4c3d-9e8f-1a2b3c4d5e6f',
    session_id: 'session-1',
  }) as unknown as SDKMessage;

/**
 * Claude Code out of usage until `reset` while `out()` holds, else
 * answering; `reset` is read at each turn.
 */
function limitedClaude(out: () => boolean, reset: () => number) {
  return fakeClaude(
    function* () {
      if (out()) yield rejected(reset());
      else yield assistant({ type: 'text', text: 'Back.' });
    },
    { isError: () => out() },
  );
}

function setUp(out: () => boolean, reset: () => number, worktrees?: string) {
  clock = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const claude = limitedClaude(out, reset);
  const runs = create(claude, {
    now,
    limitTimers: NO_TIMERS,
    ...(worktrees === undefined ? {} : { worktrees }),
  });
  const start = (prompt = 'Fix it') =>
    runs.start({ projectId, prompt, permissionMode: 'acceptEdits' });
  return { claude, runs, start };
}

const lastSent = (claude: { contents: unknown[] }) => claude.contents.at(-1);
const notes = (runs: ReturnType<typeof create>, id: string) =>
  runs
    .read(id)
    .events.flatMap((event) => (event.kind === 'note' ? [event.text] : []));

describe('runs waiting for their limit', () => {
  it('resume by themselves at the reset, as if told to continue', async () => {
    let out = true;
    const { claude, runs, start } = setUp(
      () => out,
      () => clock.getTime() + 90 * 60_000,
    );
    const { id } = await start();
    const waiting = await settled(runs, id);
    expect(waiting.status).toBe('limited');
    // Its tool's reset, and a little more for a clock that runs ahead.
    expect(Date.parse(waiting.limitWait?.retryAt ?? '')).toBe(
      clock.getTime() + 90 * 60_000 + 30_000,
    );
    later(60);
    await runs.limits.tick();
    expect(runs.get(id).status).toBe('limited');
    out = false;
    later(31);
    await runs.limits.tick();
    expect((await settled(runs, id)).status).toBe('done');
    expect(lastSent(claude)).toBe(CONTINUE_TEXT);
    expect(notes(runs, id)).toContain(
      'Waited 1 h 31 min for Claude Code’s limit.',
    );
    expect(runs.get(id).limitWait).toBeNull();
  });

  it('wait longer each time the plan is still out, and give up after a day', async () => {
    const { runs, start } = setUp(
      () => true,
      // A reset time that turns out early: it has passed already.
      () => clock.getTime() - 60_000,
    );
    const { id } = await start();
    expect((await settled(runs, id)).limitWait).toMatchObject({ tries: 0 });
    const gap = (run: { limitWait: { retryAt: string | null } | null }) =>
      (Date.parse(run.limitWait?.retryAt ?? '') - clock.getTime()) / 60_000;
    expect(gap(runs.get(id))).toBe(10);
    later(10);
    await runs.limits.tick();
    let run = await settled(runs, id);
    expect(run).toMatchObject({ status: 'limited', limitWait: { tries: 1 } });
    expect(gap(run)).toBe(20);
    expect(notes(runs, id)).toContain(
      'Claude Code was still out of usage. Trying again in 20 min.',
    );
    later(20);
    await runs.limits.tick();
    run = await settled(runs, id);
    expect(gap(run)).toBe(40);
    // A day after it began, the next try that finds it out gives up.
    later(24 * 60);
    await runs.limits.tick();
    run = await settled(runs, id);
    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/still out of usage after a day of waiting/);
  });

  it('keep a reply until they resume, and Resume now sends it at once', async () => {
    let out = true;
    const { claude, runs, start } = setUp(
      () => out,
      () => clock.getTime() + 90 * 60_000,
    );
    const { id } = await start();
    await settled(runs, id);
    const replied = await runs.reply(id, 'Also fix the tests');
    expect(replied).toMatchObject({
      status: 'limited',
      limitWait: { replyWaits: true },
    });
    expect(runs.read(id).events.at(-1)).toMatchObject({
      kind: 'user',
      text: 'Also fix the tests',
    });
    out = false;
    await runs.limits.resumeNow(id);
    expect((await settled(runs, id)).status).toBe('done');
    expect(lastSent(claude)).toBe('Also fix the tests');
    expect(notes(runs, id)).toContainEqual(
      expect.stringMatching(/^Resumed by hand after waiting/),
    );
  });

  it('stop waiting when told, and the timer leaves them stopped', async () => {
    const { runs, start } = setUp(
      () => true,
      () => clock.getTime() + 30 * 60_000,
    );
    const { id } = await start();
    await settled(runs, id);
    expect((await runs.stop(id)).status).toBe('stopped');
    later(120);
    await runs.limits.tick();
    expect(runs.get(id).status).toBe('stopped');
    await expect(runs.limits.resumeNow(id)).rejects.toThrow(/not waiting/);
  });

  it('resume one at a time a minute apart, after a restart too', async () => {
    let out = true;
    const reset = () => clock.getTime() + 30 * 60_000;
    const first = setUp(() => out, reset);
    const a = (await first.start('First')).id;
    await settled(first.runs, a);
    const b = (await first.start('Second')).id;
    await settled(first.runs, b);
    await first.runs.close();
    // Ariadne was closed past the reset: the next start finds both due.
    out = false;
    later(45);
    const runs = create(
      limitedClaude(() => out, reset),
      {
        now,
        limitTimers: NO_TIMERS,
      },
    );
    await runs.limits.tick();
    const statuses = () => [runs.get(a).status, runs.get(b).status];
    await settled(runs, a);
    expect(statuses()).toEqual(['done', 'limited']);
    await runs.limits.tick();
    expect(runs.get(b).status).toBe('limited');
    later(1);
    await runs.limits.tick();
    expect((await settled(runs, b)).status).toBe('done');
  });

  it('go before new runs from the queue when the plan is back', async () => {
    // Queued runs work on a branch of their own in a Git repository.
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=T', '-c', 'user.email=t@e', ...args],
        {
          cwd: folder,
        },
      );
    git('init', '-q');
    writeFileSync(join(folder, 'a.ts'), 'export const a = 1;\n');
    git('add', '.');
    git('commit', '-qm', 'Start');
    let out = true;
    const { claude, runs, start } = setUp(
      () => out,
      // A reset already past: only the waiting run holds the queue.
      () => Date.now() - 60_000,
      join(folder, '..', 'worktrees'),
    );
    const { id } = await start('First');
    await settled(runs, id);
    out = false;
    // Its tool's reset is past, so it tries again in 10 minutes: soon.
    later(8);
    const queued = await runs.start({
      projectId,
      prompt: 'Second',
      permissionMode: 'acceptEdits',
      queue: true,
    });
    const calls = claude.calls.length;
    // Long enough for the queue to set up a run it would start.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(runs.get(queued.id).status).toBe('queued');
    expect(claude.calls).toHaveLength(calls);
    later(3);
    await runs.limits.tick();
    expect((await settled(runs, id)).status).toBe('done');
    expect(claude.contents).toContain(CONTINUE_TEXT);
    await until(runs, () => runs.get(queued.id).status === 'done');
    expect(claude.contents.at(-1)).toBe('Second');
  });

  it("hold a schedule's run while its plan is out, then start it", async () => {
    const until = new Date(Date.now() + 60 * 60_000).toISOString();
    const { claude, runs } = setUp(
      () => false,
      () => 0,
    );
    usage.limits.out.mark('claude', until);
    const run = await runs.start(
      { projectId, prompt: 'Nightly check', permissionMode: 'acceptEdits' },
      true,
    );
    expect(run).toMatchObject({ status: 'limited', limitResumesAt: until });
    expect(claude.calls).toHaveLength(0);
    usage.limits.out.clear('claude');
    await runs.limits.resumeNow(run.id);
    expect((await settled(runs, run.id)).status).toBe('done');
    expect(lastSent(claude)).toBe('Nightly check');
  });
});

describe('Continue on…', () => {
  it('starts the other tool in the same folder with a hand-off brief', async () => {
    execFileSync('git', ['init', '-q'], { cwd: folder });
    writeFileSync(join(folder, 'jump.ts'), 'export const jump = 1;\n');
    const codex = fakeCodex((_text, tools) => said(tools, 'answer', 'Done'));
    const claude = limitedClaude(
      () => true,
      () => Date.now() + 60 * 60_000,
    );
    const runs = create(claude, {
      codex: {
        path: () => Promise.resolve('/found/codex'),
        spawn: codex.spawn,
      },
    });
    const { id } = await runs.start({
      projectId,
      prompt: 'Make the jump higher',
      permissionMode: 'plan',
    });
    expect((await settled(runs, id)).status).toBe('limited');
    await runs.limits.continueOn(id, 'codex', 'Keep the old jump as an option');
    const run = await settled(runs, id);
    expect(run).toMatchObject({
      status: 'done',
      harness: 'codex',
      connection: 'codex',
      permissionMode: 'plan',
      limitWait: null,
    });
    const brief = JSON.stringify(codex.sent('turn/start')[0]?.params);
    expect(brief).toContain('Claude Code worked on in this folder');
    expect(brief).toContain('usage limit was reached');
    expect(brief).toContain('Make the jump higher');
    expect(brief).toContain('?? jump.ts');
    expect(brief).toContain('Keep the old jump as an option');
    const events = runs.read(id).events;
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'note', text: 'Continued on Codex' }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        kind: 'user',
        text: 'Keep the old jump as an option',
      }),
    );
    // The brief itself never shows as the user's words.
    expect(
      events.some((e) => e.kind === 'user' && e.text.includes('taking over')),
    ).toBe(false);
  });

  it('refuses a working run, a cloud run and the same connection', async () => {
    const claude = limitedClaude(
      () => true,
      () => Date.now() + 60 * 60_000,
    );
    const runs = create(claude);
    const { id } = await runs.start({
      projectId,
      prompt: 'Fix it',
      permissionMode: 'acceptEdits',
    });
    await settled(runs, id);
    await expect(runs.limits.continueOn(id, 'claude')).rejects.toThrow(
      /already works on/,
    );
    await expect(runs.limits.continueOn(id, 'local')).rejects.toThrow(
      /local model/,
    );
  });

  it('leaves a run alone that started while Git was read, and takes one Continue at a time', async () => {
    const claude = limitedClaude(
      () => true,
      () => Date.now() + 60 * 60_000,
    );
    const runs = create(claude);
    const { id } = await runs.start({
      projectId,
      prompt: 'Fix it',
      permissionMode: 'acceptEdits',
    });
    await settled(runs, id);
    const records = new RunRecords({
      db: database.db,
      now: () => new Date(),
      pendingOf: () => [],
    });
    let working = false;
    let sent = 0;
    let gitDone = () => {};
    const deps = {
      records,
      identities: () => ({ identities: [], defaultId: null }) as never,
      toolName: () => 'Codex',
      working: () => working,
      send: () => {
        sent += 1;
        return Promise.resolve(runs.get(id));
      },
      // A slow Git: a reply starts the run meanwhile.
      git: () =>
        new Promise<undefined>((resolve) => {
          gitDone = () => resolve(undefined);
        }),
    };
    const first = continueOn(deps, id, 'codex');
    await expect(continueOn(deps, id, 'codex')).rejects.toThrow(
      /already moving/,
    );
    working = true;
    gitDone();
    await expect(first).rejects.toThrow(/Stop the run/);
    expect(sent).toBe(0);
    expect(runs.get(id)).toMatchObject({ harness: 'claude' });
  });
});
