import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeAcp, says, type AcpPrompt } from './acp-stand-in.ts';
import {
  create,
  dir,
  fakeClaude,
  projectId,
  settled,
  usage,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

let home: string;

beforeEach(() => {
  home = join(dir, 'home');
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(
    join(home, '.gemini', 'settings.json'),
    '{ "security": { "auth": { "selectedType": "oauth-personal" } } }',
  );
  writeFileSync(join(home, '.gemini', 'oauth_creds.json'), '{"x":1}');
});

function runWith(prompt: AcpPrompt) {
  const agent = fakeAcp(prompt);
  const runs = create(
    fakeClaude(() => []),
    { acp: { find: agent.find, spawn: agent.spawn, home } },
  );
  const start = (text: string) =>
    runs.start({
      projectId,
      prompt: text,
      harness: 'gemini',
      permissionMode: 'ask',
    });
  return { runs, start };
}

describe('limits of ACP runs', () => {
  it('waits for the plan when the tool says its quota is used up, and says when it is back', async () => {
    const { runs, start } = runWith((text) => {
      if (text === 'Fix it')
        throw new Error(
          'You have exhausted your capacity on this model. Your quota will reset after 3h0m0s.',
        );
    });
    const before = Date.now();
    const { id } = await start('Fix it');
    const run = await settled(runs, id);
    expect(run).toMatchObject({ status: 'limited', error: null });
    const back = Date.parse(run.limitResumesAt ?? '');
    expect(back).toBeGreaterThanOrEqual(before + 3 * 3_600_000);
    expect(back).toBeLessThan(Date.now() + 3 * 3_600_000 + 1_000);
    expect(usage.limits.out.list()).toEqual([
      { connection: 'gemini', until: run.limitResumesAt },
    ]);
  });

  it('shows the reset time as unknown when the tool does not say, and is out no more after a good turn', async () => {
    const { runs, start } = runWith((text, tools) => {
      if (text === 'Fix it') throw new Error('Quota exceeded for this plan');
      says(tools, 'Back.', 'm1');
    });
    const { id } = await start('Fix it');
    expect(await settled(runs, id)).toMatchObject({
      status: 'limited',
      limitResumesAt: null,
      // With no time to wait for, it tries again after a gap (#1052).
      limitWait: expect.objectContaining({ tries: 0 }),
    });
    expect(usage.limits.out.list()).toEqual([
      { connection: 'gemini', until: null },
    ]);
    await runs.reply(id, 'Continue');
    expect(await settled(runs, id)).toMatchObject({
      status: 'done',
      limitResumesAt: null,
      limitWait: null,
    });
    expect(usage.limits.out.list()).toEqual([]);
  });

  it('keeps overloaded and network errors as plain failures', async () => {
    const { runs, start } = runWith(() => {
      throw new Error('The model is overloaded (503). Try again later.');
    });
    const { id } = await start('Fix it');
    expect((await settled(runs, id)).status).toBe('failed');
    expect(usage.limits.out.list()).toEqual([]);
  });
});
