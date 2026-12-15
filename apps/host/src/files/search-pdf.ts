import { MAX_ATTACHMENT_TEXT_CHARS, MAX_PDF_BYTES } from '@ariadne/contracts';
import { pdfText } from './pdf-text/pdf-text.ts';

/** Both indexes use the same isolated reader and limits. Page labels are
 * useful in a prompt, but would turn "page" into a hit in every PDF. */
export async function searchPdfText(
  bytes: Uint8Array,
  signal: AbortSignal,
): Promise<string | undefined> {
  if (bytes.length > MAX_PDF_BYTES) return;
  try {
    const answer = await pdfText(bytes, {
      maxChars: MAX_ATTACHMENT_TEXT_CHARS,
      signal,
    });
    if ('text' in answer) return answer.text.replace(/^\[Page \d+\]\n/gm, '');
    if (!signal.aborted) console.warn('[pdf-search]', answer.problem);
  } catch (error) {
    console.warn('[pdf-search] Could not read PDF', error);
  }
}
