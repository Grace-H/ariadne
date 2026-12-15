import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { type ImageState, imagesReady } from './image-ready.ts';

const loaded: ImageState = {
  complete: true,
  naturalWidth: 640,
  naturalHeight: 480,
};
const many = (count: number, each: ImageState = loaded) =>
  Array.from({ length: count }, () => each);

describe('images ready', () => {
  it('accepts exactly the expected count, all loaded', () => {
    expect(imagesReady(many(50), 50)).toBe(true);
  });

  it('fails for none, one, 49 or too many of 50', () => {
    for (const count of [0, 1, 49, 51])
      expect(imagesReady(many(count), 50)).toBe(false);
  });

  it('fails while the last image is still loading', () => {
    const last = { ...loaded, complete: false, naturalWidth: 0 };
    expect(imagesReady([...many(49), last], 50)).toBe(false);
    expect(imagesReady([...many(49), loaded], 50)).toBe(true);
  });

  it('fails for an image that finished without a size (a failed load)', () => {
    const broken = { complete: true, naturalWidth: 0, naturalHeight: 0 };
    expect(imagesReady([...many(49), broken], 50)).toBe(false);
  });

  it('fails when no images are expected', () => {
    expect(imagesReady([], 0)).toBe(false);
  });

  it('is self-contained, so its source can run in the window', () => {
    const run = runInNewContext(
      `(${String(imagesReady)})`,
    ) as typeof imagesReady;
    expect(run(many(3), 3)).toBe(true);
    expect(run(many(2), 3)).toBe(false);
  });
});
