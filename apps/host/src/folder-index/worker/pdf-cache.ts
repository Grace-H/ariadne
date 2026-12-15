import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

/**
 * Searching a candidate must be cheap, but the folder index file must not
 * hold readable copies of a PDF's text. The lines are sealed with a key
 * made from the PDF's own bytes: the index alone shows no text, and a
 * replaced file can't give an old match, even with the same mtime. This is
 * a staleness seal, not a secret: anyone who has the PDF can open it.
 */
function key(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest();
}

export function sealLines(bytes: Uint8Array, text: string): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(bytes), nonce);
  const body = cipher.update(text);
  const end = cipher.final();
  return Buffer.concat([nonce, cipher.getAuthTag(), body, end]);
}

export function openLines(
  bytes: Uint8Array,
  stored: Buffer,
): string | undefined {
  try {
    const cipher = createDecipheriv(
      'aes-256-gcm',
      key(bytes),
      stored.subarray(0, 12),
    );
    cipher.setAuthTag(stored.subarray(12, 28));
    return Buffer.concat([
      cipher.update(stored.subarray(28)),
      cipher.final(),
    ]).toString();
  } catch {
    return undefined;
  }
}
