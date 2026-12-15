import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileProgress, LogRoot, ScanMessage } from './protocol.ts';
import { scanLogs } from './scan.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const CLAUDE_SESSION = '6f0c2a4e-8b1d-4c3e-9a7f-2d5b8e1c0a93';
const CODEX_THREAD = '0199d1c2-7a3b-7c4d-9e5f-a1b2c3d4e5f6';

let home: string;
let roots: LogRoot[];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ariadne-scan-'));
  const claude = join(home, '.claude', 'projects', '-home-me-game');
  mkdirSync(claude, { recursive: true });
  copyFileSync(
    join(FIXTURES, 'claude-session.jsonl'),
    join(claude, `${CLAUDE_SESSION}.jsonl`),
  );
  const codex = join(home, '.codex', 'sessions', '2026', '12', '10');
  mkdirSync(codex, { recursive: true });
  copyFileSync(
    join(FIXTURES, 'codex-rollout.jsonl'),
    join(codex, `rollout-2026-12-10T10-00-00-${CODEX_THREAD}.jsonl`),
  );
  roots = [
    { tool: 'claude', connection: 'claude', folder: join(home, '.claude') },
    { tool: 'codex', connection: 'codex', folder: join(home, '.codex') },
    // A tool never signed in to here: nothing to read, and no problem.
    { tool: 'codex', connection: 'codex-0000ffff', folder: join(home, 'none') },
  ];
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function scan(known: FileProgress[] = []) {
  const messages: ScanMessage[] = [];
  scanLogs({ roots, known }, (message) => messages.push(message));
  const files = messages.flatMap((message) =>
    message.type === 'file' ? [message] : [],
  );
  return { files, done: messages.at(-1) };
}

describe('reading the tools’ logs', () => {
  it('reads each turn of a Claude Code log, as the tool counted it', () => {
    const claude = scan().files.find((file) => file.root.tool === 'claude');
    expect(
      claude?.turns.map((turn) => [
        turn.model,
        turn.requestId,
        turn.tokens,
        turn.cwd,
      ]),
    ).toEqual([
      // A reply in two parts repeats its ids: the store keeps one.
      ...Array.from({ length: 2 }, () => [
        'claude-opus-5-5',
        'msg_01AbCdEfGhIjKlMnOpQrStUv:req_011CTx1a2b3c4d5e6f7g8h9i',
        {
          input: 4,
          cacheRead: 11293,
          cacheWrite: 6371,
          output: 120,
          reasoning: 0,
        },
        '/home/me/game',
      ]),
      [
        'claude-opus-5-5',
        'msg_01BcDeFgHiJkLmNoPqRsTuVw:req_011CTx2b3c4d5e6f7g8h9i0j',
        {
          input: 6,
          cacheRead: 17664,
          cacheWrite: 512,
          output: 340,
          reasoning: 0,
        },
        '/home/me/game',
      ],
      // A subagent's turn counts too; Claude Code's own made-up reply doesn't.
      [
        'claude-haiku-5-5',
        'msg_01CdEfGhIjKlMnOpQrStUvWx:req_011CTx3c4d5e6f7g8h9i0j1k',
        { input: 1500, cacheRead: 0, cacheWrite: 0, output: 80, reasoning: 0 },
        '/home/me/game',
      ],
    ]);
    expect(claude?.turns[0]).toMatchObject({
      at: '2026-12-10T09:00:05.120Z',
      sessionId: CLAUDE_SESSION,
    });
    // The broken last line.
    expect(claude?.skipped).toBe(1);
  });

  it('reads what each Codex request added, once however often it is sent', () => {
    const codex = scan().files.find((file) => file.root.tool === 'codex');
    expect(
      codex?.turns.map((turn) => [turn.at, turn.model, turn.tokens, turn.cwd]),
    ).toEqual([
      [
        '2026-12-10T10:00:06.700Z',
        'gpt-6-sol',
        {
          input: 2000,
          cacheRead: 3000,
          cacheWrite: 0,
          output: 200,
          reasoning: 120,
        },
        '/home/me/site',
      ],
      [
        '2026-12-10T10:00:20.000Z',
        'gpt-6-sol',
        {
          input: 1000,
          cacheRead: 6000,
          cacheWrite: 0,
          output: 300,
          reasoning: 180,
        },
        '/home/me/site',
      ],
    ]);
    expect(new Set(codex?.turns.map((turn) => turn.sessionId))).toEqual(
      new Set([CODEX_THREAD]),
    );
    expect(codex?.skipped).toBe(1);
    expect(codex?.progress.state?.model).toBe('gpt-6-sol');
  });

  it('skips a Codex count whose figures are not numbers, measuring on from the last good one', () => {
    const folder = join(home, '.codex', 'sessions', '2026', '12', '11');
    mkdirSync(folder, { recursive: true });
    const count = (at: string, input: unknown, output: number) =>
      JSON.stringify({
        timestamp: at,
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: input,
              cached_input_tokens: 0,
              output_tokens: output,
              reasoning_output_tokens: 0,
            },
          },
        },
      });
    writeFileSync(
      join(folder, `rollout-x-${CODEX_THREAD.replace('0199', '0200')}.jsonl`),
      [
        count('2026-12-11T08:00:00.000Z', 100, 10),
        count('2026-12-11T08:01:00.000Z', 'lots', 0),
        count('2026-12-11T08:02:00.000Z', 150, 30),
        '',
      ].join('\n'),
    );
    const file = scan().files.find((each) =>
      each.progress.path.includes('rollout-x-'),
    );
    expect(
      file?.turns.map((turn) => [turn.tokens.input, turn.tokens.output]),
    ).toEqual([
      [100, 10],
      [50, 20],
    ]);
    expect(file?.skipped).toBe(1);
  });

  it('reads nothing again from a file that did not change', () => {
    const first = scan();
    const again = scan(first.files.map((file) => file.progress));
    expect(again.files).toEqual([]);
    expect(again.done).toEqual({ type: 'done', problem: null });
  });

  describe('a file read in several parts', () => {
    const claude = () =>
      join(
        home,
        '.claude',
        'projects',
        '-home-me-game',
        `${CLAUDE_SESSION}.jsonl`,
      );
    /** Turn `n` of a long log: about 1,023 bytes, so parts end mid-chunk. */
    const turn = (n: number) => {
      const line = JSON.stringify({
        type: 'assistant',
        sessionId: CLAUDE_SESSION,
        timestamp: '2026-12-11T09:00:00.000Z',
        requestId: `req_${n}`,
        message: {
          id: `msg_${n}`,
          model: 'claude-opus-5-5',
          usage: { input_tokens: 1, output_tokens: 2, pad: '' },
        },
      });
      return line.replace(
        '"pad":""',
        `"pad":"${'p'.repeat(1_023 - line.length + 8)}"`,
      );
    };

    it('says a file is read only once its last whole line is, and resumes otherwise', () => {
      const count = Math.ceil((20 * 1024 * 1024) / 1_024);
      writeFileSync(
        claude(),
        Array.from({ length: count }, (_, n) => turn(n)).join('\n') +
          '\n{"partial":',
      );
      roots = roots.slice(0, 1);
      const first = scan();
      const parts = first.files.filter((file) => file.turns.length > 0);
      expect(parts.length).toBeGreaterThan(2);
      for (const part of parts)
        expect(part.turns.length).toBeLessThan(8 * 1_024 + 2);
      expect(parts.reduce((sum, part) => sum + part.turns.length, 0)).toBe(
        count,
      );
      // Parts before the last carry no size and time to stop a resume on.
      const progress = first.files.map((file) => file.progress);
      for (const each of progress.slice(0, -1)) expect(each.size).toBe(-1);
      const last = progress.at(-1);
      expect(last?.size).toBeGreaterThan(0);
      // Stopped after the first part: the unchanged file is read on.
      const resumed = scan([progress[0] as FileProgress]);
      expect(
        resumed.files.reduce((sum, part) => sum + part.turns.length, 0),
      ).toBe(count - (parts[0]?.turns.length ?? 0));
      // Read to its last whole line: nothing more until it changes.
      expect(scan([last as FileProgress]).files).toEqual([]);
    });
  });
});
