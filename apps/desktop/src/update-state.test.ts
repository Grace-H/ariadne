import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  UpdateController,
  type UpdateControllerOptions,
  type UpdateState,
} from './update-state.ts';

class FakeUpdater extends EventEmitter {
  check = vi.fn<
    () => Promise<{
      isUpdateAvailable: boolean;
      updateInfo: { version: string };
    } | null>
  >(async () => ({
    isUpdateAvailable: true,
    updateInfo: { version: '0.1.92' },
  }));
  download = vi.fn<() => Promise<unknown>>(async () => []);
  quitAndInstall = vi.fn<(silent?: boolean, runAfter?: boolean) => void>();
  /** The build electron-updater would download: the last one offered. */
  held: string | undefined;
  async checkForUpdates() {
    const result = await this.check();
    if (result?.isUpdateAvailable) this.held = result.updateInfo.version;
    return result;
  }
  async downloadUpdate() {
    const files = await this.download();
    // As electron-updater: the build it holds, whatever the line shows.
    this.emit('update-downloaded', { version: this.held });
    return files;
  }
}

function setup({
  prepared = true,
  installer = true,
  fit,
  wayBack,
}: {
  prepared?: boolean;
  installer?: boolean;
  fit?: UpdateControllerOptions['fit'];
  wayBack?: UpdateControllerOptions['wayBack'];
} = {}) {
  const updater = new FakeUpdater();
  const prepareInstall = vi.fn(async () => prepared);
  const restart = vi.fn();
  const startTrial = vi.fn<(version: string) => Promise<void>>(
    async () => undefined,
  );
  const cancelTrial = vi.fn();
  const controller = new UpdateController({
    updater,
    current: '0.1.89',
    installerReady: () => installer,
    prepareInstall,
    restart,
    startTrial,
    cancelTrial,
    installTimeoutMs: 50,
    ...(fit ? { fit } : {}),
    ...(wayBack ? { wayBack } : {}),
  });
  const states: UpdateState['status'][] = [];
  controller.onState((state) => states.push(state.status));
  return {
    updater,
    controller,
    prepareInstall,
    restart,
    startTrial,
    cancelTrial,
    states,
  };
}

function httpError(status: number): Error {
  return Object.assign(new Error(`HttpError: ${status} Not Found`), {
    statusCode: status,
  });
}

const noUpdate = {
  isUpdateAvailable: false,
  updateInfo: { version: '0.1.89' },
};

function update(version: string) {
  return { isUpdateAvailable: true, updateInfo: { version } };
}

afterEach(() => vi.useRealTimers());

describe('UpdateController', () => {
  it('offers a newer build', async () => {
    const { controller, states } = setup();
    await controller.check();
    expect(states).toEqual(['checking', 'available']);
    expect(controller.state).toMatchObject({ version: '0.1.92' });
  });

  it('says when the app is up to date', async () => {
    const { controller, updater } = setup();
    updater.check.mockResolvedValue({
      isUpdateAvailable: false,
      updateInfo: { version: '0.1.89' },
    });
    await controller.check();
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'idle',
      checked: true,
    });
  });

  it('downloads, saves, stops and installs on one click', async () => {
    const { controller, updater, prepareInstall, states } = setup();
    await controller.check();
    const done = controller.update();
    updater.emit('download-progress', { percent: 12.7 });
    updater.emit('download-progress', { percent: 12.9 });
    updater.emit('download-progress', { percent: 50 });
    await done;
    expect(states).toEqual([
      'checking',
      'available',
      'downloading',
      'downloading',
      'downloading',
      'installing',
    ]);
    expect(prepareInstall).toHaveBeenCalledOnce();
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
    expect(prepareInstall.mock.invocationCallOrder[0]).toBeLessThan(
      updater.quitAndInstall.mock.invocationCallOrder[0]!,
    );
  });

  it('adds a steady speed and the time left while downloading', async () => {
    let now = 0;
    const updater = new FakeUpdater();
    const controller = new UpdateController({
      updater,
      current: '0.1.89',
      installerReady: () => true,
      prepareInstall: async () => false,
      restart: () => undefined,
      now: () => now,
    });
    await controller.check();
    let finish!: () => void;
    updater.download.mockReturnValue(
      new Promise((resolve) => (finish = () => resolve([]))),
    );
    const done = controller.update();
    const mb = 1024 * 1024;
    const total = 100 * mb;
    for (let second = 1; second <= 3; second++) {
      now = second * 1000;
      updater.emit('download-progress', {
        percent: second,
        transferred: second * mb,
        total,
        bytesPerSecond: mb,
      });
    }
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'downloading',
      version: '0.1.92',
      percent: 3,
      bytes: total,
      // Still reads "1.0 MB/s, about 2 min left", so it stays as first shown.
      bytesPerSecond: mb,
      secondsLeft: 99,
    });
    finish();
    await done;
    // Once downloaded, the line no longer shows a pace.
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'ready',
      version: '0.1.92',
    });
  });

  it('tells windows only when the speed reads differently', async () => {
    vi.useFakeTimers();
    let now = 0;
    const updater = new FakeUpdater();
    const controller = new UpdateController({
      updater,
      current: '0.1.89',
      installerReady: () => true,
      prepareInstall: async () => false,
      restart: () => undefined,
      now: () => now,
    });
    await controller.check();
    updater.download.mockReturnValue(new Promise(() => undefined));
    void controller.update();
    const mb = 1024 * 1024;
    const shown: UpdateState[] = [];
    controller.onState((state) => shown.push(state));
    // Many small reports within a second, as a download in parts sends.
    for (let i = 0; i <= 20; i++) {
      now = i * 50;
      updater.emit('download-progress', {
        percent: 10,
        transferred: 10 * mb + i * 0.1 * mb,
        bytesPerSecond: 2 * mb + i,
      });
    }
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ bytesPerSecond: 2 * mb });
    // A download that stops reporting loses its speed, not its progress.
    vi.advanceTimersByTime(5_000);
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'downloading',
      version: '0.1.92',
      percent: 10,
    });
  });

  it('keeps the download when the user keeps the app open', async () => {
    const { controller, updater } = setup({ prepared: false });
    await controller.check();
    await controller.update();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      status: 'ready',
      version: '0.1.92',
    });
    // A later click installs without downloading again.
    await controller.update();
    expect(updater.download).toHaveBeenCalledOnce();
  });

  it('restarts the app when the installer never takes over', async () => {
    const { controller, restart } = setup();
    await controller.check();
    await controller.update();
    await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
    expect(controller.state.status).toBe('error');
  });

  it('starts a trial of the new build right before installing', async () => {
    const { controller, updater, prepareInstall, startTrial } = setup();
    await controller.check();
    await controller.update();
    expect(startTrial).toHaveBeenCalledWith('0.1.92');
    expect(prepareInstall.mock.invocationCallOrder[0]!).toBeLessThan(
      startTrial.mock.invocationCallOrder[0]!,
    );
    expect(startTrial.mock.invocationCallOrder[0]!).toBeLessThan(
      updater.quitAndInstall.mock.invocationCallOrder[0]!,
    );
  });

  it('never installs without a way back the user did not accept', async () => {
    const { controller, updater, startTrial, cancelTrial, restart } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    startTrial.mockRejectedValueOnce(new Error('The watchdog did not start'));
    await controller.check();
    await controller.update();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(cancelTrial).toHaveBeenCalledOnce();
    // The host stopped for the install: the app starts again.
    expect(restart).toHaveBeenCalledOnce();
    expect(controller.state).toMatchObject({
      status: 'error',
      message: expect.stringContaining('way back') as unknown,
    });
  });

  it('starts no trial when the user keeps the app open', async () => {
    const { controller, startTrial } = setup({ prepared: false });
    await controller.check();
    await controller.update();
    expect(startTrial).not.toHaveBeenCalled();
  });

  it('calls the trial off when the installer never takes over', async () => {
    const { controller, cancelTrial, restart } = setup();
    await controller.check();
    await controller.update();
    await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
    expect(cancelTrial).toHaveBeenCalledOnce();
  });

  it('restarts at once when the installer fails to start', async () => {
    const { controller, updater, restart } = setup();
    updater.quitAndInstall.mockImplementation(() => {
      updater.emit('error', new Error('spawn EPERM'));
    });
    await controller.check();
    await controller.update();
    expect(restart).toHaveBeenCalledOnce();
    // The timer is gone too: no second restart.
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(restart).toHaveBeenCalledOnce();
  });

  it('stops nothing when the download is missing', async () => {
    const { controller, prepareInstall, updater } = setup({
      installer: false,
    });
    await controller.check();
    await controller.update();
    expect(prepareInstall).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(controller.state.status).toBe('available');
  });

  it("names the feed's latest build while none is downloaded", async () => {
    const { controller, updater } = setup();
    updater.check.mockResolvedValue(update('0.1.128'));
    await controller.check({ quiet: true });
    // 128 was withdrawn: Update now would fetch 126, so say so.
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check({ quiet: true });
    expect(controller.state).toMatchObject({ version: '0.1.126' });
  });

  it('does not take a failed background check for a failed install', async () => {
    const { controller, updater, prepareInstall, restart } = setup();
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    // The user kept the app open once: the build waits, downloaded.
    prepareInstall.mockResolvedValueOnce(false);
    await controller.update();
    expect(controller.state.status).toBe('ready');
    let fail!: () => void;
    updater.check.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => {
          // As electron-updater: the event first, then the rejection.
          const error = new Error('getaddrinfo ENOTFOUND');
          updater.emit('error', error);
          reject(error);
        };
      }),
    );
    const background = controller.check({ quiet: true });
    const installing = controller.update();
    // The check fails once the host has stopped, right before the installer.
    await new Promise((resolve) => setTimeout(resolve));
    fail();
    await Promise.all([background, installing]);
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
    expect(controller.state.status).toBe('installing');
    expect(restart).not.toHaveBeenCalled();
    // The installer's own failure is still caught.
    updater.emit('error', new Error('spawn failed'));
    expect(restart).toHaveBeenCalledOnce();
  });

  it('sets up the download right before it starts', async () => {
    const updater = new FakeUpdater();
    const beforeDownload = vi.fn(async () => undefined);
    const controller = new UpdateController({
      updater,
      current: '0.1.89',
      installerReady: () => true,
      prepareInstall: async () => false,
      restart: vi.fn(),
      beforeDownload,
    });
    await controller.check();
    expect(beforeDownload).not.toHaveBeenCalled();
    await controller.update();
    expect(beforeDownload).toHaveBeenCalledOnce();
    expect(beforeDownload.mock.invocationCallOrder[0]).toBeLessThan(
      updater.download.mock.invocationCallOrder[0]!,
    );
  });

  it('downloads anyway when setting up a partial download fails', async () => {
    const updater = new FakeUpdater();
    const controller = new UpdateController({
      updater,
      current: '0.1.89',
      installerReady: () => true,
      prepareInstall: async () => false,
      restart: vi.fn(),
      beforeDownload: () => Promise.reject(new Error('EPERM')),
    });
    await controller.check();
    await controller.update();
    expect(updater.download).toHaveBeenCalledOnce();
  });

  it('says how many bytes the download fetches', async () => {
    const { controller, updater } = setup();
    await controller.check();
    let resolve = () => {};
    updater.download.mockReturnValue(
      new Promise((done) => (resolve = () => done([]))),
    );
    const done = controller.update();
    await vi.waitFor(() => expect(updater.download).toHaveBeenCalled());
    // A partial download: only the changed parts.
    updater.emit('download-progress', {
      percent: 50,
      transferred: 2_000_000,
      total: 4_000_000,
    });
    expect(controller.state).toMatchObject({ percent: 50, bytes: 4_000_000 });
    // A report without a total keeps the last one.
    updater.emit('download-progress', { percent: 60 });
    expect(controller.state).toMatchObject({ percent: 60, bytes: 4_000_000 });
    // It fell back to the whole installer.
    updater.emit('download-progress', {
      percent: 1,
      transferred: 1_500_000,
      total: 158_000_000,
    });
    expect(controller.state).toMatchObject({ percent: 1, bytes: 158_000_000 });
    resolve();
    await done;
  });

  it('treats a release gone before the download as an error', async () => {
    const { controller, updater } = setup();
    updater.download.mockRejectedValue(httpError(404));
    await controller.check();
    await controller.update();
    expect(controller.state.status).toBe('error');
  });

  it('reports a failed download without installing', async () => {
    const { controller, updater } = setup();
    updater.download.mockRejectedValue(new Error('socket hang up'));
    await controller.check();
    await controller.update();
    expect(controller.state.status).toBe('error');
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it('says a refused check failed, without asking for a token', async () => {
    const { controller, updater, states } = setup();
    updater.check.mockRejectedValue(
      new Error('Unable to find latest version on GitHub: HttpError: 401'),
    );
    await controller.check({ quiet: true });
    // A background check stays quiet; nothing asks for a token.
    expect(states).toEqual([]);
    updater.check.mockRejectedValue(httpError(404));
    await controller.check();
    expect(controller.state.status).toBe('error');
  });

  it('keeps quiet about a failed background check', async () => {
    const { controller, updater, states } = setup();
    updater.check.mockResolvedValue(noUpdate);
    await controller.check();
    updater.check.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    await controller.check({ quiet: true });
    expect(controller.state).toMatchObject({ status: 'idle', checked: true });
    await controller.check();
    expect(controller.state.status).toBe('error');
    expect(states).toEqual(['checking', 'idle', 'checking', 'error']);
  });

  it('checks in the background without redrawing the line', async () => {
    const { controller, updater, states } = setup();
    updater.check.mockResolvedValue(noUpdate);
    await controller.check({ quiet: true });
    await controller.check({ quiet: true });
    expect(updater.check).toHaveBeenCalledTimes(2);
    // No "Checking…" flash, and no change when the answer is the same.
    expect(states).toEqual(['idle']);
  });

  it('offers a newer build that appears while one is available', async () => {
    const { controller, updater, states } = setup();
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check({ quiet: true });
    updater.check.mockResolvedValue(update('0.1.128'));
    await controller.check({ quiet: true });
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'available',
      version: '0.1.128',
    });
    expect(states).toEqual(['available', 'available']);
    await controller.update();
    expect(updater.download).toHaveBeenCalledOnce();
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
    expect(controller.state).toMatchObject({ version: '0.1.128' });
  });

  it('offers a newer build in place of one already downloaded', async () => {
    const { controller, updater } = setup({ prepared: false });
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check({ quiet: true });
    await controller.update();
    expect(controller.state).toMatchObject({
      status: 'ready',
      version: '0.1.126',
    });
    updater.check.mockResolvedValue(update('0.1.128'));
    await controller.check({ quiet: true });
    expect(controller.state).toMatchObject({
      status: 'available',
      version: '0.1.128',
    });
    // Update now downloads the newer build rather than installing the old one.
    await controller.update();
    expect(updater.download).toHaveBeenCalledTimes(2);
  });

  it('keeps the downloaded build when the feed has nothing newer', async () => {
    const { controller, updater, states } = setup({ prepared: false });
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    await controller.update();
    states.length = 0;
    await controller.check({ quiet: true });
    updater.check.mockResolvedValue(update('0.1.120'));
    await controller.check({ quiet: true });
    updater.check.mockResolvedValue(noUpdate);
    await controller.check({ quiet: true });
    updater.check.mockRejectedValue(httpError(401));
    await controller.check({ quiet: true });
    expect(states).toEqual([]);
    expect(controller.state).toMatchObject({
      status: 'ready',
      version: '0.1.126',
    });
  });

  it('offers a build the feed changed to while the click waited', async () => {
    const { controller, updater, startTrial } = setup();
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    let answer!: (value: Awaited<ReturnType<typeof updater.check>>) => void;
    updater.check.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const background = controller.check({ quiet: true });
    const updating = controller.update();
    answer(update('0.1.128'));
    await Promise.all([background, updating]);
    // Nothing downloaded: the user chose 0.1.126, the updater holds 0.1.128.
    expect(updater.download).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      status: 'available',
      version: '0.1.128',
    });
    // A click of its own installs the build it names.
    await controller.update();
    expect(startTrial).toHaveBeenCalledWith('0.1.128');
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('shares one request between a background check and a click', async () => {
    const { controller, updater, states } = setup();
    let answer!: (value: Awaited<ReturnType<typeof updater.check>>) => void;
    updater.check.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const background = controller.check({ quiet: true });
    const click = controller.check();
    answer(update('0.1.128'));
    await Promise.all([background, click]);
    expect(updater.check).toHaveBeenCalledOnce();
    expect(states).toEqual(['checking', 'available']);
  });

  it('checks on focus at most once in a while', async () => {
    let now = 0;
    const updater = new FakeUpdater();
    updater.check.mockResolvedValue(noUpdate);
    const controller = new UpdateController({
      updater,
      current: '0.1.89',
      installerReady: () => true,
      prepareInstall: async () => true,
      restart: () => undefined,
      now: () => now,
    });
    await controller.checkIfDue(1000);
    now = 999;
    await controller.checkIfDue(1000);
    expect(updater.check).toHaveBeenCalledOnce();
    // Any check counts, the timer's and the user's too.
    now = 1500;
    await controller.check();
    now = 2000;
    await controller.checkIfDue(1000);
    expect(updater.check).toHaveBeenCalledTimes(2);
    now = 2500;
    await controller.checkIfDue(1000);
    expect(updater.check).toHaveBeenCalledTimes(3);
  });

  it('does not check again while downloading', async () => {
    const { controller, updater } = setup();
    await controller.check();
    let finish!: () => void;
    updater.download.mockReturnValue(
      new Promise((r) => (finish = () => r([]))),
    );
    const done = controller.update();
    await controller.check();
    expect(updater.check).toHaveBeenCalledOnce();
    finish();
    await done;
  });

  it('survives an error event with no other listener', () => {
    const { updater } = setup();
    expect(() => updater.emit('error', new Error('boom'))).not.toThrow();
  });
});

describe('UpdateController: size and free space', () => {
  const MB = 1024 * 1024;
  const fits = {
    size: 85 * MB,
    installSize: 310 * MB,
    space: 'ok',
    drive: 'C:',
  } as const;
  const short = {
    size: 85 * MB,
    installSize: 310 * MB,
    space: 'short',
    drive: 'C:',
    needed: 459 * MB,
    free: 180 * MB,
  } as const;

  it('offers a build with its size and whether it fits', async () => {
    const fit = vi.fn(async () => fits);
    const { controller } = setup({ fit });
    await controller.check();
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'available',
      version: '0.1.92',
      ...fits,
    });
    expect(fit).toHaveBeenCalledWith({ version: '0.1.92' }, false);
  });

  it('refuses to download when there is too little room', async () => {
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValueOnce(fits)
      .mockResolvedValueOnce(short);
    const { controller, updater, prepareInstall } = setup({ fit });
    await controller.check();
    await controller.update();
    expect(updater.download).not.toHaveBeenCalled();
    expect(prepareInstall).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      status: 'available',
      version: '0.1.92',
      ...short,
    });
  });

  it('offers the update again once space is freed', async () => {
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValueOnce(short)
      .mockResolvedValue(fits);
    const { controller, updater } = setup({ fit });
    await controller.check();
    expect(controller.state).toMatchObject({ space: 'short' });
    await controller.check();
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'available',
      version: '0.1.92',
      ...fits,
    });
    await controller.update();
    expect(updater.download).toHaveBeenCalledOnce();
  });

  it('checks only the install room for a build already downloaded', async () => {
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValue(fits);
    const { controller, prepareInstall } = setup({ fit, prepared: false });
    await controller.check();
    await controller.update();
    expect(controller.state.status).toBe('ready');
    fit.mockResolvedValueOnce(short);
    await controller.update();
    expect(fit).toHaveBeenLastCalledWith({ version: '0.1.92' }, true);
    expect(prepareInstall).toHaveBeenCalledOnce();
    expect(controller.state).toMatchObject({ status: 'ready', space: 'short' });
    // Check again measures the install once more.
    await controller.check();
    expect(controller.state).toMatchObject({ status: 'ready', space: 'ok' });
  });

  it('measures again on Check again even when the feed is out of reach', async () => {
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValueOnce(short)
      .mockResolvedValue(fits);
    const { controller, updater } = setup({ fit });
    await controller.check();
    updater.check.mockRejectedValueOnce(new Error('offline'));
    await controller.check();
    expect(controller.state).toMatchObject({
      status: 'available',
      space: 'ok',
    });
  });

  it('offers a newer build in place of a downloaded one that did not fit', async () => {
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValue(fits);
    const { controller, updater } = setup({ fit, prepared: false });
    await controller.check();
    await controller.update();
    fit.mockResolvedValueOnce(short);
    await controller.update();
    expect(controller.state).toMatchObject({ status: 'ready', space: 'short' });
    updater.check.mockResolvedValueOnce(update('0.1.93'));
    await controller.check();
    expect(controller.state).toMatchObject({
      status: 'available',
      version: '0.1.93',
      space: 'ok',
    });
  });

  it('updates anyway when the space cannot be measured', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fit = vi.fn(async () => {
      throw new Error('EPERM');
    });
    const { controller, updater } = setup({ fit });
    await controller.check();
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'available',
      version: '0.1.92',
    });
    await controller.update();
    expect(updater.download).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('starts one download when Update now is clicked twice', async () => {
    let measured: () => void = () => undefined;
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValueOnce(fits)
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            measured = () => resolve(fits);
          }),
      );
    const { controller, updater } = setup({ fit });
    await controller.check();
    const first = controller.update();
    const second = controller.update();
    measured();
    await Promise.all([first, second]);
    expect(updater.download).toHaveBeenCalledOnce();
  });
});

describe('UpdateController: the build the user chose', () => {
  it('installs the build the line showed when the feed changes while measuring', async () => {
    let measured: () => void = () => undefined;
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockResolvedValueOnce({})
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            measured = () => resolve({});
          }),
      );
    const { controller, updater, startTrial } = setup({ fit });
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    const updating = controller.update();
    // While Update now measures, no check reaches the feed.
    updater.check.mockResolvedValue(update('0.1.128'));
    await controller.check({ quiet: true });
    await controller.checkIfDue(0);
    measured();
    await updating;
    expect(updater.check).toHaveBeenCalledOnce();
    expect(updater.held).toBe('0.1.126');
    expect(startTrial).toHaveBeenCalledWith('0.1.126');
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('offers the build that came down when it is not the one shown', async () => {
    const { controller, updater, startTrial, prepareInstall } = setup();
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    updater.download.mockImplementation(async () => {
      // The updater swapped its offer under the download.
      updater.held = '0.1.128';
      return [];
    });
    await controller.update();
    expect(prepareInstall).not.toHaveBeenCalled();
    expect(startTrial).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      status: 'ready',
      version: '0.1.128',
    });
  });

  it('treats a download that names no build as failed', async () => {
    const { controller, updater, prepareInstall } = setup();
    await controller.check();
    updater.held = undefined;
    updater.download.mockImplementation(async () => {
      updater.held = undefined;
      return [];
    });
    await controller.update();
    expect(prepareInstall).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({ status: 'error' });
  });
});

describe('UpdateController: the way back', () => {
  it('asks before installing a build that could not come back', async () => {
    const wayBack = vi.fn<() => Promise<string | undefined>>(
      async () => 'its installer could not be downloaded',
    );
    const { controller, updater, prepareInstall, startTrial } = setup({
      wayBack,
    });
    const shown: UpdateState[] = [];
    controller.onState((state) => shown.push(state));
    await controller.check();
    await controller.update();
    expect(shown).toContainEqual({
      current: '0.1.89',
      status: 'installing',
      version: '0.1.92',
      checkingWayBack: true,
    });
    // Nothing closed: the line says why and waits for the user.
    expect(prepareInstall).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(controller.state).toEqual({
      current: '0.1.89',
      status: 'ready',
      version: '0.1.92',
      noWayBack: 'its installer could not be downloaded',
    });

    // Update now again checks again.
    wayBack.mockResolvedValueOnce(undefined);
    await controller.update();
    expect(startTrial).toHaveBeenCalledWith('0.1.92');
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('installs anyway once the user chose to', async () => {
    const wayBack = vi.fn(async () => 'the watchdog could not be set up');
    const { controller, updater, startTrial, restart } = setup({ wayBack });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    startTrial.mockRejectedValue(new Error('No place to run the watchdog'));
    await controller.check();
    await controller.update();
    expect(controller.state).toMatchObject({ status: 'ready' });
    await controller.update({ anyway: true });
    expect(wayBack).toHaveBeenCalledOnce();
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
    expect(restart).not.toHaveBeenCalled();
  });

  it('asks first even when anyway comes before the line said so', async () => {
    const wayBack = vi.fn(async () => 'its installer could not be downloaded');
    const { controller, updater } = setup({ wayBack });
    await controller.check();
    await controller.update({ anyway: true });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      noWayBack: expect.any(String) as unknown,
    });
  });

  it('takes a check that fails for no way back', async () => {
    const wayBack = vi.fn(async () => {
      throw new Error('disk gone');
    });
    const { controller, updater } = setup({ wayBack });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await controller.check();
    await controller.update();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      status: 'ready',
      noWayBack: 'it could not be checked',
    });
  });
});

describe('UpdateController: a click on a line redrawn since', () => {
  it('does nothing when the line changed under the press', async () => {
    const { controller, updater } = setup();
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    // A background check offers a newer build while the button is pressed.
    updater.check.mockResolvedValue(update('0.1.128'));
    await controller.check({ quiet: true });
    expect(controller.state).toMatchObject({ version: '0.1.128' });
    await controller.update({ version: '0.1.126' });
    expect(updater.download).not.toHaveBeenCalled();
    await controller.update({ version: '0.1.128' });
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('measures the newer build it offers when the feed moved on', async () => {
    const fit = vi
      .fn<NonNullable<UpdateControllerOptions['fit']>>()
      .mockImplementation(async (info) => ({
        size: Number(info.version.split('.')[2]),
      }));
    const { controller, updater } = setup({ fit });
    updater.check.mockResolvedValue(update('0.1.126'));
    await controller.check();
    let answer!: (value: Awaited<ReturnType<typeof updater.check>>) => void;
    updater.check.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const background = controller.check({ quiet: true });
    const updating = controller.update({ version: '0.1.126' });
    answer(update('0.1.128'));
    await Promise.all([background, updating]);
    expect(updater.download).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({
      status: 'available',
      version: '0.1.128',
      size: 128,
    });
  });
});
