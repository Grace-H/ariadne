import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { LimitPolicy, RunHarness } from '@ariadne/contracts';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IdentityStore } from '../identities/store.ts';
import { fakeCodex, said } from './codex-stand-in.ts';
import type { Timers } from './limits/limit-waits.ts';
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

const NO_TIMERS: Timers = { set: () => undefined, clear: () => {} };

/** Claude Code stopped by its limit on every turn; Codex answers. */
const claudeOut = () =>
  fakeClaude(
    function* () {
      yield {
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'rejected',
          rateLimitType: 'five_hour',
          utilization: 1,
          resetsAt: Math.floor((Date.now() + 90 * 60_000) / 1000),
        },
        uuid: '6c1d8a9e-2f4b-4c3d-9e8f-1a2b3c4d5e6f',
        session_id: 'session-1',
      } as unknown as SDKMessage;
    },
    { isError: () => true },
  );

/** Sets what the default identity does when its plan runs out. */
function setLimits(policy: LimitPolicy, order?: RunHarness[]): void {
  const store = new IdentityStore({
    db: database.db,
    connections: { find: () => undefined },
  });
  store.update(store.setup().defaultId, { limits: { policy, order } });
}

function setUp(extra: { signedIn?: (id: string) => Promise<boolean> } = {}) {
  const codex = fakeCodex((_text, tools) => said(tools, 'answer', 'Done'));
  const runs = create(claudeOut(), {
    codex: {
      path: () => Promise.resolve('/found/codex'),
      spawn: codex.spawn,
    },
    limitTimers: NO_TIMERS,
    ...extra,
  });
  const start = (queue = false, holdWhileOut = false) =>
    runs.start(
      {
        projectId,
        prompt: 'Fix it',
        permissionMode: 'acceptEdits',
        ...(queue ? { queue: true } : {}),
      },
      holdWhileOut,
    );
  return { codex, runs, start };
}

const notes = (runs: ReturnType<typeof create>, id: string) =>
  runs
    .read(id)
    .events.flatMap((event) => (event.kind === 'note' ? [event.text] : []));

describe('what an identity does when its plan runs out', () => {
  it('waits by default, as before', async () => {
    const { runs, start } = setUp();
    const { id } = await start();
    expect((await settled(runs, id)).status).toBe('limited');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(runs.get(id)).toMatchObject({
      status: 'limited',
      harness: 'claude',
    });
  });

  it('goes on with the next tool in its order, and says so in the timeline', async () => {
    setLimits('next');
    const { runs, start } = setUp();
    const { id } = await start();
    await until(runs, () => runs.get(id).harness === 'codex');
    expect((await settled(runs, id)).status).toBe('done');
    expect(notes(runs, id)).toContain(
      'Continued on Codex because Claude Code is out of usage',
    );
  });

  it('skips a tool that is not signed in or is out, and waits when none is left', async () => {
    setLimits('next', ['claude', 'copilot', 'codex']);
    const asked: string[] = [];
    const { runs, start } = setUp({
      signedIn: (connection) => {
        asked.push(connection);
        return Promise.resolve(connection === 'codex');
      },
    });
    const { id } = await start();
    await until(runs, () => runs.get(id).harness === 'codex');
    await settled(runs, id);
    expect(asked).toContain('copilot');

    // Codex is out as well: nothing is left, so the next run waits.
    usage.limits.out.mark(
      'codex',
      new Date(Date.now() + 3_600_000).toISOString(),
    );
    const second = await start();
    await settled(runs, second.id);
    await until(runs, () =>
      notes(runs, second.id).some((text) => text.includes('no other tool')),
    );
    expect(runs.get(second.id)).toMatchObject({
      status: 'limited',
      harness: 'claude',
    });
    expect(notes(runs, second.id).join('\n')).toContain(
      'no other tool in Personal’s order has room, so this run waits',
    );
  });

  it('with Ask me waits and points to Continue on…, once', async () => {
    setLimits('ask');
    const { runs, start } = setUp();
    const { id } = await start();
    await settled(runs, id);
    await until(runs, () =>
      notes(runs, id).some((t) => t.includes('Continue on…')),
    );
    expect(runs.get(id)).toMatchObject({
      status: 'limited',
      harness: 'claude',
    });
    expect(
      notes(runs, id).filter((t) => t.includes('Continue on…')),
    ).toHaveLength(1);
  });

  it("carries a schedule's run on the next tool when its plan is out at the start", async () => {
    setLimits('next');
    usage.limits.out.mark(
      'claude',
      new Date(Date.now() + 3_600_000).toISOString(),
    );
    const { runs, start } = setUp();
    const run = await start(false, true);
    expect(run.status).toBe('limited');
    await until(runs, () => runs.get(run.id).harness === 'codex');
    expect((await settled(runs, run.id)).status).toBe('done');
  });

  it('uses the chosen identity’s next tool for a queued run when the project would wait', async () => {
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=T', '-c', 'user.email=t@e', ...args],
        { cwd: folder },
      );
    git('init', '-q');
    writeFileSync(join(folder, 'a.ts'), 'export const a = 1;\n');
    git('add', '.');
    git('commit', '-qm', 'Start');
    const store = new IdentityStore({
      db: database.db,
      connections: { find: () => undefined },
    });
    const work = store.add('Work').identities.find((i) => i.name === 'Work')!;
    store.update(work.id, { limits: { policy: 'next' } });
    usage.limits.out.mark(
      'claude',
      new Date(Date.now() + 3_600_000).toISOString(),
    );
    const codex = fakeCodex((_text, tools) => said(tools, 'answer', 'Done'));
    const runs = create(
      fakeClaude(function* () {
        yield assistant({ type: 'text', text: 'Hi' });
      }),
      {
        codex: {
          path: () => Promise.resolve('/found/codex'),
          spawn: codex.spawn,
        },
        worktrees: join(folder, '..', 'worktrees'),
        limitTimers: NO_TIMERS,
      },
    );
    const queued = await runs.start({
      projectId,
      identityId: work.id,
      prompt: 'Later',
      permissionMode: 'acceptEdits',
      queue: true,
    });
    await until(runs, () => runs.get(queued.id).harness === 'codex');
    await until(runs, () => runs.get(queued.id).status === 'done');
    expect(notes(runs, queued.id)).toContain(
      'Queued on Codex because Claude Code is out of usage.',
    );
  });

  it('looks at runs already waiting when the identity changes its mind', async () => {
    const { runs, start } = setUp();
    const { id } = await start();
    await settled(runs, id);
    expect(runs.get(id)).toMatchObject({
      status: 'limited',
      harness: 'claude',
    });
    setLimits('next');
    await runs.limits.tick();
    await until(runs, () => runs.get(id).harness === 'codex');
    expect((await settled(runs, id)).status).toBe('done');
  });
});
