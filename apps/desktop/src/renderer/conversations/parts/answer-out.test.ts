// @vitest-environment happy-dom
import type { ConversationMessage } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerOut } from './answer-out.ts';

const out = new Map<string, string | null>();
vi.mock('../../connection-out.ts', () => ({
  outOf: (id: string) => (out.has(id) ? { until: out.get(id) } : undefined),
}));

const now = new Date('2026-12-16T12:00:00');

const answer = {
  id: 7,
  role: 'assistant',
  text: '',
  error: 'Claude’s usage limit was reached.',
  ai: { provider: 'claude' },
} as unknown as ConversationMessage;

function options() {
  return {
    retry: vi.fn(),
    models: () => [
      { label: 'Claude Opus', ai: { provider: 'claude' as const } },
      { label: 'GPT-5', ai: { provider: 'codex' as const } },
    ],
    showAnswer: vi.fn(),
    modelName: () => undefined,
  } as unknown as Parameters<typeof answerOut>[1] & {
    retry: ReturnType<typeof vi.fn>;
  };
}

describe('an answer whose tool is out of usage', () => {
  afterEach(() => {
    out.clear();
    vi.useRealTimers();
  });

  it('shows nothing while the tool has room', () => {
    expect(answerOut(answer, options(), now)).toEqual([]);
  });

  it('says until when, and asks the next tool with room instead', () => {
    out.set('claude', '2026-12-16T15:40:00');
    const given = options();
    const [line] = answerOut(answer, given, now);
    expect(line?.textContent).toMatch(/^Claude Code is out until today/);
    const ask = [...(line?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent.startsWith('Ask '),
    );
    expect(ask?.textContent).toBe('Ask Codex instead');
    ask?.click();
    expect(given.retry).toHaveBeenCalledWith(answer, { provider: 'codex' });
  });

  it('asks again by itself at the reset after Retry at, until cancelled', () => {
    vi.useFakeTimers({ now });
    out.set('claude', '2026-12-16T15:40:00');
    out.set('codex', null);
    const given = options();
    const [line] = answerOut(answer, given, now);
    const buttons = [...(line?.querySelectorAll('button') ?? [])];
    // Codex is out too: no tool to ask instead.
    expect(buttons).toHaveLength(1);
    const retry = buttons[0]!;
    document.body.append(line!);
    expect(retry.textContent).toMatch(/^Retry today/);
    retry.click();
    expect(retry.getAttribute('aria-pressed')).toBe('true');
    vi.advanceTimersByTime(3 * 3_600_000 + 41 * 60_000);
    expect(given.retry).toHaveBeenCalledWith(answer);
    retry.click();
    retry.click();
    expect(retry.getAttribute('aria-pressed')).toBe('false');
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(given.retry).toHaveBeenCalledTimes(1);
    // Leaving the conversation drops a Retry at… that waits.
    retry.click();
    line!.remove();
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(given.retry).toHaveBeenCalledTimes(1);
  });
});
