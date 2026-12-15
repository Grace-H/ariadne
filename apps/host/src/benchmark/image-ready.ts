// When the images of a page are all there (#1490). Plain values in and a
// plain function, so the rule can be tested without a window; the benchmark
// hands this function's source to the window (`scripts/benchmark/window.mjs`),
// so it may use nothing outside itself.

/** What a window knows of one image element. */
export interface ImageState {
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
}

/**
 * True only when exactly `expected` images are on the page and every one
 * has loaded and has a size. A missing image, an unfinished one and a
 * broken one (complete, but no size) all fail.
 */
export function imagesReady(
  images: readonly ImageState[],
  expected: number,
): boolean {
  return (
    expected > 0 &&
    images.length === expected &&
    images.every(
      (image) =>
        image.complete && image.naturalWidth > 0 && image.naturalHeight > 0,
    )
  );
}
