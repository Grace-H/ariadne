import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchGoodInstaller, findGoodInstaller } from './good-installer.ts';
import { readTrial } from './update-rollback.ts';
import {
  INSTALLER_STILL_DOWNLOADING,
  NO_INSTALLER_DOWNLOADED,
  NO_INSTALLER_PUBLISHED,
  NO_WATCHDOG,
  WayBack,
  type WayBackOptions,
} from './update-way-back.ts';

vi.mock('./good-installer.ts', () => ({
  findGoodInstaller: vi.fn(),
  fetchGoodInstaller: vi.fn(),
}));

const find = vi.mocked(findGoodInstaller);
const fetchInstaller = vi.mocked(fetchGoodInstaller);
const RUNTIME = {
  nodePath: '/runtime/ariadne',
  script: '/runtime/watchdog.mjs',
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'way-back-'));
  find.mockReset();
  fetchInstaller.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function wayBack(options: Partial<WayBackOptions> = {}) {
  return new WayBack({
    version: '0.1.89',
    goodDir: join(dir, 'good'),
    trialFile: join(dir, 'update-trial.json'),
    watchdog: async () => RUNTIME,
    owner: 'owner',
    repo: 'repo',
    fetch: vi.fn(),
    ...options,
  });
}

describe('WayBack.check', () => {
  it('is ready with a kept installer and a watchdog', async () => {
    find.mockReturnValue('/good/Ariadne-Setup-0.1.89.exe');
    expect(await wayBack().check()).toBeUndefined();
    expect(fetchInstaller).not.toHaveBeenCalled();
  });

  it('fetches a missing installer first (a cold cache)', async () => {
    find.mockReturnValue(undefined);
    fetchInstaller.mockResolvedValue('/good/Ariadne-Setup-0.1.89.exe');
    expect(await wayBack().check()).toBeUndefined();
    expect(fetchInstaller).toHaveBeenCalledOnce();
  });

  it('says when the release is gone', async () => {
    find.mockReturnValue(undefined);
    fetchInstaller.mockResolvedValue(undefined);
    expect(await wayBack().check()).toBe(NO_INSTALLER_PUBLISHED);
  });

  it('says when the installer could not come down (offline, no space)', async () => {
    find.mockReturnValue(undefined);
    fetchInstaller.mockRejectedValue(new Error('ENOSPC'));
    expect(await wayBack().check()).toBe(NO_INSTALLER_DOWNLOADED);
  });

  it('asks instead of waiting long for the installer', async () => {
    find.mockReturnValue(undefined);
    fetchInstaller.mockReturnValue(new Promise(() => undefined));
    expect(await wayBack({ fetchWaitMs: 10 }).check()).toBe(
      INSTALLER_STILL_DOWNLOADING,
    );
  });

  it('says when the watchdog cannot run', async () => {
    find.mockReturnValue('/good/Ariadne-Setup-0.1.89.exe');
    expect(await wayBack({ watchdog: async () => undefined }).check()).toBe(
      NO_WATCHDOG,
    );
    const failing = wayBack({
      watchdog: () => Promise.reject(new Error('EPERM')),
    });
    expect(await failing.check()).toBe(NO_WATCHDOG);
  });

  it('shares one fetch between the background and a click', async () => {
    find.mockReturnValue(undefined);
    let done!: (path: string) => void;
    fetchInstaller.mockReturnValue(new Promise((resolve) => (done = resolve)));
    const back = wayBack();
    const background = back.ensureInstaller();
    const click = back.check();
    done('/good/Ariadne-Setup-0.1.89.exe');
    expect(await background).toBe('kept');
    expect(await click).toBeUndefined();
    expect(fetchInstaller).toHaveBeenCalledOnce();
  });
});

class FakeChild extends EventEmitter {
  unref = vi.fn();
}

describe('WayBack.arm', () => {
  it('records the trial and resolves once the watchdog runs', async () => {
    find.mockReturnValue('/good/Ariadne-Setup-0.1.89.exe');
    const child = new FakeChild();
    const spawn = vi.fn(() => {
      setTimeout(() => child.emit('spawn'));
      return child;
    });
    const back = wayBack({
      spawn,
    });
    await back.arm('0.1.92', { inTray: true });
    expect(spawn).toHaveBeenCalledWith(
      RUNTIME.nodePath,
      [RUNTIME.script, join(dir, 'update-trial.json')],
      expect.objectContaining({ detached: true }),
    );
    expect(readTrial(join(dir, 'update-trial.json'))).toMatchObject({
      from: '0.1.89',
      to: '0.1.92',
      state: 'installing',
      inTray: true,
    });
    expect(child.unref).toHaveBeenCalled();
    // A later error is only logged.
    child.emit('error', new Error('late'));
  });

  it('removes the record and throws when the watchdog does not start', async () => {
    find.mockReturnValue('/good/Ariadne-Setup-0.1.89.exe');
    const child = new FakeChild();
    const spawn = vi.fn(() => {
      setTimeout(() => child.emit('error', new Error('ENOENT')));
      return child;
    });
    const back = wayBack({
      spawn,
    });
    await expect(back.arm('0.1.92', { inTray: false })).rejects.toThrow(
      'ENOENT',
    );
    expect(readTrial(join(dir, 'update-trial.json'))).toBeUndefined();
  });

  it('throws without an installer to go back to', async () => {
    find.mockReturnValue(undefined);
    await expect(wayBack().arm('0.1.92', { inTray: false })).rejects.toThrow(
      'No installer',
    );
  });
});
