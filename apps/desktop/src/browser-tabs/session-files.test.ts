import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

let dataDir = '';
let quit: () => void;
vi.mock('electron', () => ({
  app: {
    getPath: () => dataDir,
    once: () => undefined,
  },
}));
vi.spyOn(process, 'once').mockImplementation(((
  event: string,
  callback: () => void,
) => {
  // Only the marker's listener: a quit and `app.exit` both end in `exit`.
  if (event === 'exit') quit = callback;
  return process;
}) as never);

const { setUpTabSession } = await import('./session-files.ts');
const { GET_ON_START_CHANNEL, ON_START_CHANNEL, SET_ON_START_CHANNEL } =
  await import('./channels.ts');

type Handler = (event: unknown, value?: unknown) => unknown;

function setUp(dir = mkdtempSync(join(tmpdir(), 'tab-session-'))) {
  dataDir = dir;
  const handlers = new Map<string, Handler>();
  const broadcast: unknown[][] = [];
  const windows = {
    handle: (channel: string, handler: Handler) =>
      handlers.set(channel, handler),
    send: (...args: unknown[]) => broadcast.push(args),
  };
  const store = setUpTabSession(windows as never, (profile) => {
    if (profile === 'p-gone') throw new Error('No such profile');
  });
  const call = (channel: string, value?: unknown) =>
    handlers.get(channel)!({}, value);
  return { store, call, broadcast };
}

afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

describe('the tabs’ files', () => {
  it('offers recovery once after a kill, never on first start or after quit', () => {
    const first = setUp();
    expect(first.store().unclean).toBe(false);
    const restarted = setUp(dataDir);
    expect(restarted.store().unclean).toBe(true);
    expect(restarted.store().unclean).toBe(false);
    quit();
    expect(setUp(dataDir).store().unclean).toBe(false);
  });

  it('keeps the tabs, and reads the pinned tabs of older builds until then', () => {
    const t = setUp();
    expect(t.store().load()).toBeUndefined();
    const pinned = { tabs: [{ url: 'https://a.example/', profile: 'p-1' }] };
    writeFileSync(
      join(dataDir, 'browser-pinned-tabs.json'),
      JSON.stringify(pinned),
    );
    expect(setUp(dataDir).store().load()).toEqual(pinned);
    const session = { tabs: [], active: -1 };
    const saving = setUp(dataDir).store();
    saving.save(JSON.stringify(session));
    expect(setUp(dataDir).store().load()).toEqual(session);
    // A broken file of tabs never brings back the old pinned tabs.
    writeFileSync(join(dataDir, 'browser-tabs.json'), '{"tabs":');
    const broken = setUp(dataDir).store();
    expect(broken.load()).toBeUndefined();
    expect(broken.known('p-1')).toBe(true);
    expect(broken.known('p-gone')).toBe(false);
  });

  it('keeps each window’s tabs apart in one file, for the next start', () => {
    const t = setUp();
    const one = t.store();
    const two = t.store();
    const pinned = { tabs: [], active: -1, marker: 'pinned' };
    const plain = { tabs: [], active: -1, marker: 'plain' };
    one.save(JSON.stringify(pinned));
    two.save(JSON.stringify(plain));
    quit();
    const restarted = setUp(dataDir);
    expect(restarted.store().load()).toEqual(pinned);
    expect(restarted.store().load()).toEqual(plain);
  });

  it('keeps On start and tells every window', () => {
    const t = setUp();
    expect(t.call(GET_ON_START_CHANNEL)).toBe('continue');
    expect(t.store().onStart()).toBe('continue');
    expect(() => t.call(SET_ON_START_CHANNEL, 'restore')).toThrow();
    t.call(SET_ON_START_CHANNEL, 'new-tab');
    expect(t.broadcast).toEqual([[ON_START_CHANNEL, 'new-tab']]);
    expect(t.store().onStart()).toBe('new-tab');
    // Read again from its file at the next start.
    expect(setUp(dataDir).call(GET_ON_START_CHANNEL)).toBe('new-tab');
  });
});

describe('On start when its file can’t be written', () => {
  it('says so, so the picker shows why', () => {
    const t = setUp();
    // A folder where the file goes: writing it fails.
    mkdirSync(join(dataDir, 'browser-start.json.tmp'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => t.call(SET_ON_START_CHANNEL, 'new-tab')).toThrow(
      'Could not save',
    );
    warn.mockRestore();
    expect(t.broadcast).toEqual([[ON_START_CHANNEL, 'new-tab']]);
  });
});
