import { describe, expect, it, vi } from 'vitest';
import { parseBrowserAction } from './browser-state.ts';
import { pictureInPicture } from './picture-in-picture.ts';
import { asView, FakeView } from './test-fixtures/fake-page.ts';
import { BOUNDS, setUp } from './test-fixtures/window-tabs-setup.ts';

function video(width: number, paused = true) {
  return {
    paused,
    videoWidth: width,
    getBoundingClientRect: () => ({ width, height: 100 }),
    requestPictureInPicture: vi.fn(),
  };
}

function page(...videos: ReturnType<typeof video>[]) {
  const contents = asView(new FakeView('default', false)).webContents;
  const document = {
    pictureInPictureElement: undefined as unknown,
    exitPictureInPicture: vi.fn(),
    getElementsByTagName: (tag: string) => (tag === 'video' ? videos : []),
  };
  vi.spyOn(contents, 'executeJavaScriptInIsolatedWorld').mockImplementation(
    (world, scripts, gesture) => {
      expect(world).not.toBe(0);
      expect(gesture).toBe(true);
      // eslint-disable-next-line @typescript-eslint/no-implied-eval -- execute the isolated script as Chromium would
      const run = new Function('document', `return ${scripts[0]!.code}`) as (
        doc: object,
      ) => Promise<string>;
      return run(document);
    },
  );
  return { document, toggle: () => pictureInPicture(contents) };
}

describe('Picture in picture', () => {
  it('prefers the largest playing video, then exits without starting another', async () => {
    const large = video(900);
    const playing = video(300, false);
    const t = page(large, video(200, false), playing);
    expect(await t.toggle()).toBeUndefined();
    expect(playing.requestPictureInPicture).toHaveBeenCalledOnce();
    t.document.pictureInPictureElement = playing;
    expect(await t.toggle()).toBeUndefined();
    expect(t.document.exitPictureInPicture).toHaveBeenCalledOnce();
    expect(playing.requestPictureInPicture).toHaveBeenCalledOnce();
    expect(large.requestPictureInPicture).not.toHaveBeenCalled();
  });

  it('chooses the largest available paused video and handles refusal', async () => {
    const largest = video(700);
    const t = page(
      video(200),
      largest,
      video(0, false),
      Object.assign(video(900), { disablePictureInPicture: true }),
    );
    expect(await t.toggle()).toBeUndefined();
    expect(largest.requestPictureInPicture).toHaveBeenCalledOnce();
    largest.requestPictureInPicture.mockRejectedValue(new Error('blocked'));
    expect(await t.toggle()).toContain('unavailable');
  });

  it('opens nothing once the caller gave up waiting', async () => {
    const only = video(500);
    const t = page(only);
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValueOnce(1_000).mockReturnValue(10_000);
    expect(await t.toggle()).toContain('unavailable');
    expect(only.requestPictureInPicture).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it('reports a missing video from both the menu and the parsed browser action', async () => {
    const message = await page().toggle();
    expect(message).toBe('No video found on this page.');
    const t = setUp();
    t.tabs.act({ type: 'layout', shown: true, bounds: BOUNDS });
    t.tabs.act({ type: 'open', text: 'a.example' });
    const id = t.state().activeId!;
    const contents = t.views[0]!.webContents;
    contents.scriptAnswer = Promise.resolve('missing');
    t.tabs.act(parseBrowserAction({ type: 'picture-in-picture', id })!);
    t.tabs.act({ type: 'tab-menu', id });
    const item = t.menus[0]!.template.find(
      (entry) => entry.label === 'Picture in picture',
    );
    (item!.click as () => void)();
    await vi.waitFor(() => expect(t.notice).toHaveBeenCalledTimes(2));
    expect(t.notice).toHaveBeenCalledWith(message);
    t.tabs.dispose();
  });
});
