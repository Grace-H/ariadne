import { describe, expect, it } from 'vitest';
import { CaptureMethods, MAX_CAPTURE_SELECTION } from './capture.ts';

const { params } = CaptureMethods['capture.note'];
const webPage = { url: 'https://example.com/post', title: 'A post' };

describe('capture.note, a whole selection saved as a page', () => {
  it('needs the web page it came from, with no clip of its own', () => {
    const target = { kind: 'newPage', selection: 'Text' };
    expect(params.safeParse({ text: 'Note', target }).success).toBe(false);
    expect(
      params.safeParse({
        text: 'Note',
        target,
        webPage: { ...webPage, selection: 'A clip' },
      }).success,
    ).toBe(false);
    expect(params.safeParse({ text: 'Note', target, webPage }).success).toBe(
      true,
    );
  });

  it('holds at most the longest selection', () => {
    const note = (length: number) => ({
      text: 'Note',
      target: { kind: 'newPage', selection: 'x'.repeat(length) },
      webPage,
    });
    expect(params.safeParse(note(MAX_CAPTURE_SELECTION)).success).toBe(true);
    expect(params.safeParse(note(MAX_CAPTURE_SELECTION + 1)).success).toBe(
      false,
    );
    expect(params.safeParse(note(0)).success).toBe(false);
  });
});
