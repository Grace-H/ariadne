// A separate event keeps a frame key out of the window's shortcuts,
// including capture listeners that would see a synthetic keydown.
const FRAME_KEY = 'mail-frame-key';

export function listenForMailKeydown(
  area: HTMLElement,
  handle: (event: KeyboardEvent) => void,
): void {
  area.addEventListener('keydown', handle);
  area.addEventListener(FRAME_KEY, (event) => {
    if (event instanceof KeyboardEvent) handle(event);
  });
}

/**
 * Listens once for keys that message frames of `area` send. The listener
 * lets go of the window when `area` has left the page.
 */
export function listenForFrameKeys(area: HTMLElement): void {
  const receive = (event: MessageEvent<unknown>) => {
    if (!area.isConnected) window.removeEventListener('message', receive);
    else receiveFrameKey(area, event);
  };
  window.addEventListener('message', receive);
}

/** Only the focused, opaque message frame can speak for the reader. */
function receiveFrameKey(
  area: HTMLElement,
  event: MessageEvent<unknown>,
): void {
  const frame = document.activeElement;
  if (
    event.origin !== 'null' ||
    !(frame instanceof HTMLIFrameElement) ||
    !frame.matches('iframe.mail-frame') ||
    !area.contains(frame) ||
    frame.closest('[hidden]') ||
    !event.source ||
    event.source !== frame.contentWindow
  )
    return;
  const key = event.data;
  // Keep in step with the key list of the frame's own script (mail/frame.ts).
  if (
    typeof key !== 'string' ||
    !/^(?:[jkocrafevhu/]|Escape|Delete|Ctrl\+u)$/.test(key)
  )
    return;
  const unsubscribe = key === 'Ctrl+u';
  frame.dispatchEvent(
    new KeyboardEvent(FRAME_KEY, {
      bubbles: true,
      key: unsubscribe ? 'u' : key,
      ctrlKey: unsubscribe,
    }),
  );
}
