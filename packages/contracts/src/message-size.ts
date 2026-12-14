/*
 * How big a message between a client and the host may be. A change Undo
 * takes back by sending the old values to the host again (a deleted
 * column, a retype, a value set on many rows) must fit this when it is
 * sent, so the host measures that message before it makes the change.
 */

/** Largest message a client may send the host, in bytes. */
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

/** Room kept for the request's id and the envelope around its params. */
const ENVELOPE_BYTES = 256;

/**
 * Whether a request calling `method` with `params` fits in one message:
 * its UTF-8 bytes as sent, with room for the id and envelope.
 */
export function fitsInMessage(method: string, params: unknown): boolean {
  const sent = JSON.stringify({ id: '', method, params });
  return (
    new TextEncoder().encode(sent).length + ENVELOPE_BYTES <= MAX_MESSAGE_BYTES
  );
}
