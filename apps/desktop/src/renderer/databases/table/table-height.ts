/**
 * Sample a layout once. Taking a fresh median on every scroll would move
 * thousands of unseen rows whenever more short titles came into view.
 * A row already on screen changing height tells us the text reflowed,
 * including after a font loaded or a column was dragged.
 */
export function watchTableHeight(
  body: HTMLTableSectionElement,
  resize: (height: number) => void,
  signal: AbortSignal,
): void {
  if (typeof ResizeObserver === 'undefined') return;
  const previous = new WeakMap<HTMLElement, number>();
  let width = 0;
  let sampled = false;
  let frame: number | undefined;
  const observer = new ResizeObserver(() => {
    if (!body.querySelector('.virtual-gap')) {
      sampled = false;
      return;
    }
    const heights: number[] = [];
    let changed = !sampled || width !== body.clientWidth;
    for (const row of body.querySelectorAll<HTMLElement>('tr[data-id]')) {
      if (!row.offsetHeight) continue;
      const height = row.offsetHeight;
      const before = previous.get(row);
      if (before !== undefined && before !== height) changed = true;
      previous.set(row, height);
      heights.push(height);
    }
    if (!changed || !heights.length) return;
    sampled = true;
    width = body.clientWidth;
    heights.sort((a, b) => a - b);
    const middle = Math.floor(heights.length / 2);
    const median =
      (heights[middle]! + heights[Math.floor((heights.length - 1) / 2)]!) / 2;
    // Changing the spacers inside the observer would resize its own target.
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = undefined;
      resize(median);
    });
  });
  observer.observe(body);
  signal.addEventListener('abort', () => {
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  });
}
