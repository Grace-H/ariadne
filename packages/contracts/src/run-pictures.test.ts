import { describe, expect, it } from 'vitest';
import { RunMethods } from './runs.ts';

function png(size = 8) {
  const bytes = Buffer.alloc(size);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  return { mediaType: 'image/png', data: bytes.toString('base64') };
}

function accepts(...pictures: unknown[]) {
  return RunMethods['runs.start'].params.safeParse({
    projectId: '00000000-0000-4000-8000-000000000001',
    prompt: 'See this',
    pictures,
  }).success;
}

describe('run pictures', () => {
  it('checks signatures and base64 even for files labelled as pictures', () => {
    expect(
      accepts(
        png(),
        { mediaType: 'image/jpeg', data: '/9j/' },
        { mediaType: 'image/webp', data: 'UklGRgAAAABXRUJQ' },
      ),
    ).toBe(true);
    expect(accepts({ ...png(), mediaType: 'image/jpeg' })).toBe(false);
    expect(accepts({ ...png(), data: '!' })).toBe(false);
    expect(accepts({ ...png(), data: '!!!!' })).toBe(false);
    expect(accepts({ mediaType: 'image/gif', data: 'R0lGOA==' })).toBe(false);
  });
  it('rejects bad base64 after a valid signature before decoding anything', () => {
    // The first 16 characters are a valid PNG header; the rest is not base64.
    const header = png(12).data;
    expect(header).toHaveLength(16);
    expect(accepts({ mediaType: 'image/png', data: header })).toBe(true);
    expect(accepts({ mediaType: 'image/png', data: `${header}!!!!` })).toBe(
      false,
    );
    expect(accepts({ mediaType: 'image/png', data: `${header}AA` })).toBe(
      false,
    );
  });
  it('caps count, individual size and total decoded bytes including padding', () => {
    expect(accepts(png(), png(), png(), png())).toBe(true);
    expect(accepts(png(), png(), png(), png(), png())).toBe(false);
    expect(accepts(png(3_750_001))).toBe(false);
    expect(accepts(png(3_750_000), png(1_492_880))).toBe(true);
    expect(accepts(png(3_750_000), png(1_492_881))).toBe(false);
  });
});
