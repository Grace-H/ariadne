import {
  DEFAULT_LIMITS,
  type ConnectionId,
  type Identity,
} from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { nextTool } from './next-tool.ts';

const OWN = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  copilot: 'copilot',
} as const;
const identity = (
  connections: Identity['connections'] = OWN,
  order = DEFAULT_LIMITS.order,
): Pick<Identity, 'connections' | 'limits'> => ({
  connections,
  limits: { policy: 'next', order },
});
const room = { isOut: () => false, ready: () => Promise.resolve(true) };

describe('the next tool of an identity', () => {
  it('is the first one down its order with room', async () => {
    expect(await nextTool(room, identity(), 'claude')).toEqual({
      harness: 'codex',
      connection: 'codex',
    });
    const out = new Set<ConnectionId>(['codex']);
    expect(
      await nextTool(
        { ...room, isOut: (c) => out.has(c) },
        identity(),
        'claude',
      ),
    ).toMatchObject({ harness: 'gemini' });
  });

  it('skips a tool that is out or not signed in, and says none when nothing is left', async () => {
    const all = {
      isOut: (c: ConnectionId) => c === 'codex',
      ready: (c: ConnectionId) => Promise.resolve(c !== 'gemini'),
    };
    // Antigravity shares Gemini's company, and Copilot is the one left.
    expect(await nextTool(all, identity(), 'claude')).toMatchObject({
      harness: 'antigravity',
    });
    expect(
      await nextTool(
        { isOut: () => true, ready: () => Promise.resolve(true) },
        identity(),
        'claude',
      ),
    ).toBeUndefined();
  });

  it('moves between companies only, and only down the order', async () => {
    // Gemini CLI's plan is Antigravity's: the next one is another company's.
    expect(await nextTool(room, identity(), 'gemini')).toMatchObject({
      harness: 'copilot',
    });
    expect(await nextTool(room, identity(), 'copilot')).toBeUndefined();
    expect(
      await nextTool(
        room,
        identity(OWN, ['copilot', 'claude', 'codex', 'gemini', 'antigravity']),
        'copilot',
      ),
    ).toMatchObject({ harness: 'claude' });
  });

  it("uses only the identity's own connections", async () => {
    const work = identity({ ...OWN, codex: 'codex-0a1b2c3d' });
    expect(await nextTool(room, work, 'claude')).toEqual({
      harness: 'codex',
      connection: 'codex-0a1b2c3d',
    });
    // Its own Codex is out, the default one's room is not Work's to use.
    const out = new Set<ConnectionId>(['codex-0a1b2c3d']);
    expect(
      await nextTool({ ...room, isOut: (c) => out.has(c) }, work, 'claude'),
    ).toMatchObject({ harness: 'gemini' });
  });
});
