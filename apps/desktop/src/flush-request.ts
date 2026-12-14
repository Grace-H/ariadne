/**
 * The handshake that lets a window save before it closes. Each request has
 * its own id and only a reply that carries it counts, so a late answer to an
 * earlier request (one that timed out) cannot let a later close through.
 */
let lastRequestId = 0;

export interface FlushRequestOptions {
  /** Sends the request, with its id, to the window. */
  send: (requestId: number) => void;
  /** Hears the window's replies until the returned function is called. */
  listen: (
    onReply: (sender: unknown, requestId: unknown, saved: unknown) => void,
  ) => () => void;
  /** Whether a reply came from the window that was asked. */
  isWindow: (sender: unknown) => boolean;
  /** How long to wait for the answer. */
  timeoutMs?: number;
}

/**
 * Asks a window to save pending edits. Resolves true once the matching reply
 * says it has, and false when it reports a failure or does not answer in time.
 */
export function requestFlush({
  send,
  listen,
  isWindow,
  timeoutMs = 3000,
}: FlushRequestOptions): Promise<boolean> {
  const requestId = ++lastRequestId;
  return new Promise((resolve) => {
    const done = (saved: boolean) => {
      clearTimeout(timer);
      stop();
      resolve(saved);
    };
    const stop = listen((sender, id, saved) => {
      if (id === requestId && isWindow(sender)) done(saved === true);
    });
    const timer = setTimeout(() => done(false), timeoutMs);
    send(requestId);
  });
}
