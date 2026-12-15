import type { MessagePort } from 'node:worker_threads';
import type { Embedder } from '../embeddings.ts';
import type { EmbedAnswer, EmbedAsk } from './protocol.ts';

/**
 * Answers the host's asks with `embedder`, inside the embedding thread. Calls
 * overlap the way the host makes them; `dispose` frees the model and ends the
 * thread's work, so the thread exits by itself.
 */
export function serve(embedder: Embedder, port: MessagePort): void {
  // Vectors are copied, not transferred: they are small, and an embedder may
  // hand out views of one buffer, which a transfer would detach.
  const reply = (answer: EmbedAnswer) => port.postMessage(answer);
  port.on('message', (ask: EmbedAsk) => {
    if (ask.type === 'dispose') {
      void (embedder.dispose?.() ?? Promise.resolve())
        .catch(() => {})
        .then(() => port.close());
      return;
    }
    embedder.embed(ask.texts).then(
      (vectors) => reply({ type: 'done', id: ask.id, vectors }),
      (error: unknown) =>
        reply({
          type: 'failed',
          id: ask.id,
          message: describe(error),
        }),
    );
  });
}

/** The error's words with its cause's (`fetch failed: getaddrinfo ENOTFOUND`). */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? error.cause.message : '';
  return cause && !error.message.includes(cause)
    ? `${error.message}: ${cause}`
    : error.message;
}
