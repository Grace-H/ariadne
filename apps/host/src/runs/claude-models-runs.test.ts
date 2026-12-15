import type { ModelInfo, Options } from '@anthropic-ai/claude-agent-sdk';
import type { RunQuery } from '../claude-code/claude-code.ts';
import { CLAUDE_MODELS } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  claudeModels,
  listClaudeModels,
} from '../claude-code/claude-models.ts';
import {
  create,
  fakeClaude,
  projectId,
  settled,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

/** What Claude Code 2.1.345 answers `supportedModels()` with. */
const LISTED: ModelInfo[] = [
  {
    value: 'default',
    resolvedModel: 'claude-opus-5-5',
    displayName: 'Default (recommended)',
    description: 'Use the default model (currently Opus 5.5)',
  },
  {
    value: 'opus',
    resolvedModel: 'claude-opus-5-5',
    displayName: 'Opus',
    description: 'Opus 5.5 · Best for everyday, complex tasks',
  },
  {
    value: 'fable',
    resolvedModel: 'claude-fable-5-2',
    displayName: 'Fable',
    description: 'Fable 5.2 · Most capable for your hardest tasks',
  },
  {
    value: 'sonnet',
    resolvedModel: 'claude-sonnet-5-5',
    displayName: 'Sonnet',
    description: 'Sonnet 5.5 · Efficient for routine tasks',
  },
  {
    value: 'haiku',
    resolvedModel: 'claude-haiku-5-5',
    displayName: 'Haiku',
    description: 'Haiku 5.5 · Fastest for quick answers',
  },
];

const noClaude = fakeClaude(() => []);

afterEach(() => {
  vi.useRealTimers();
});

describe('Claude models', () => {
  it('names each model by its full id and version, without the default row', () => {
    expect(claudeModels(LISTED)).toEqual([
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
    ]);
  });

  it.each(['opus', 'sonnet'])(
    'lists and forwards the 1M %s alias unchanged',
    async (family) => {
      const base = LISTED.find((m) => m.value === family)!;
      const alias = family + '[1m]';
      const claude = fakeClaude(() => []);
      const runs = create(claude, {
        askClaudeModels: async () => [base, { ...base, value: alias }],
      });
      const models = await runs.models('claude');
      expect(
        claudeModels([
          {
            value: alias,
            displayName: base.displayName + ' (1M)',
            description: '',
          },
        ]),
      ).toEqual(models.slice(1));
      expect(models.map((m) => m.id)).toEqual([base.resolvedModel, alias]);
      expect(models[1]?.label).toContain('1M');
      const run = await runs.start({
        projectId,
        prompt: 'Summarize the project',
        model: models[1]!.id,
        permissionMode: 'acceptEdits',
      });
      await settled(runs, run.id);
      expect(claude.calls[0]?.model).toBe(alias);
    },
  );

  it('fails a run on an unavailable 1M alias with what Claude Code said', async () => {
    const query: RunQuery = () =>
      // eslint-disable-next-line require-yield -- a run that fails before it says anything
      (async function* () {
        throw new Error(
          'There\u2019s an issue with the selected model (opus[1m]). It may not exist or you may not have access to it.',
        );
      })();
    const runs = create(query);
    const run = await runs.start({
      projectId,
      prompt: 'Summarize the project',
      model: 'opus[1m]',
      permissionMode: 'acceptEdits',
    });
    const ended = await settled(runs, run.id);
    expect(ended.status).toBe('failed');
    expect(ended.error).toContain('selected model (opus[1m])');
  });

  it('keeps an alias without a resolved id, and leaves out what is no model name', () => {
    expect(
      claudeModels([
        { value: 'opus[2m]', displayName: 'Opus (2M)', description: '' },
        { value: 'best', displayName: 'Best', description: 'Something else' },
        { value: 'best', displayName: 'Best again', description: '' },
        { value: 'odd', displayName: '', description: '' },
      ]),
    ).toEqual([
      { id: 'best', label: 'Claude Best' },
      { id: 'odd', label: 'Claude odd' },
    ]);
  });

  it('asks Claude Code at its path, out of any project, and gives up after the wait', async () => {
    let asked: Options | undefined;
    const listed = await listClaudeModels({
      ask: (options) => {
        asked = options;
        return new Promise(() => {});
      },
      path: '/found/claude',
      env: { PATH: '/bin' },
      waitMs: 10,
    });
    expect(listed).toBeUndefined();
    expect(asked).toMatchObject({
      pathToClaudeCodeExecutable: '/found/claude',
      env: { PATH: '/bin' },
      settingSources: ['user'],
    });
    // Stopped once the wait is over.
    expect(asked?.abortController?.signal.aborted).toBe(true);
  });

  it('offers what Claude Code lists to runs, asking it once', async () => {
    const ask = vi.fn(() => Promise.resolve(LISTED));
    const runs = create(noClaude, { askClaudeModels: ask });
    const [models] = await Promise.all([
      runs.models('claude'),
      runs.models('claude'),
    ]);
    expect(models.map((m) => m.id)).toEqual([
      'claude-opus-5-5',
      'claude-fable-5-2',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
    ]);
    await runs.models('claude');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('offers the current family, Fable included, when Claude Code can’t say, and asks again later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const ask = vi
      .fn<() => Promise<ModelInfo[]>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(LISTED.slice(0, 2));
    const runs = create(noClaude, { askClaudeModels: ask });
    expect(await runs.models('claude')).toEqual(CLAUDE_MODELS);
    expect(CLAUDE_MODELS.map((m) => m.id)).toContain('claude-fable-5-2');
    // Kept for a minute, so the pickers don't start it on every look.
    expect(await runs.models('claude')).toEqual(CLAUDE_MODELS);
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(await runs.models('claude')).toEqual([
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
    ]);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks again once the sign-in changed', async () => {
    const ask = vi.fn(() => Promise.resolve(LISTED.slice(0, 2)));
    const runs = create(noClaude, { askClaudeModels: ask });
    await runs.models('claude');
    runs.forgetModels('claude');
    await runs.models('claude');
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
