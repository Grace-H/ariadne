import type { WebContents } from 'electron';
import { withTimeout } from '../with-timeout.ts';

const ANSWER_MS = 5000;

/** Runs in the page's isolated world. Keep all its dependencies inside. */
async function toggleVideo(deadline: number) {
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture();
    return 'done';
  }

  const videos = document.getElementsByTagName('video');
  if (!videos.length) return 'missing';
  let best: HTMLVideoElement | undefined;
  let playing = false;
  let area = -1;
  // Bound layout work even on a page full of video thumbnails.
  const count = Math.min(videos.length, 1000);
  for (let i = 0; i < count; i++) {
    const video = videos[i]!;
    if (video.disablePictureInPicture || !video.videoWidth || video.error)
      continue;
    const active = !video.paused && !video.ended;
    const { width, height } = video.getBoundingClientRect();
    if (active !== playing ? active : width * height > area) {
      best = video;
      playing = active;
      area = width * height;
    }
  }
  if (!best) return 'unavailable';
  // The caller gave up after the deadline and said so: open nothing late.
  if (Date.now() > deadline) return 'late';
  await best.requestPictureInPicture();
  return 'done';
}

/** The tab menu and Ctrl+K both supply a user gesture. Only return our own messages. */
export async function pictureInPicture(
  contents: WebContents,
): Promise<string | undefined> {
  const unavailable =
    'Picture in picture is unavailable. Try playing the video first.';
  try {
    const answer: unknown = await withTimeout(
      contents.executeJavaScriptInIsolatedWorld(
        1048,
        [{ code: `(${String(toggleVideo)})(${Date.now() + ANSWER_MS})` }],
        true,
      ),
      ANSWER_MS,
    );
    if (answer === 'done') return undefined;
    if (answer === 'missing') return 'No video found on this page.';
    if (answer === undefined) return 'The page did not answer. Try again.';
    return unavailable;
  } catch {
    // Chromium rejects the request when the site disallows picture in picture.
    return unavailable;
  }
}
