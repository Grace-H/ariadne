import { expect, it } from 'vitest';
import { typicalMs } from '../../../../../test-fixtures/timing.ts';
import { openLines, sealLines } from './pdf-cache.ts';

it('opens lines only with the bytes they were sealed with', () => {
  const bytes = Buffer.from('%PDF one');
  const sealed = sealLines(bytes, 'Orchard\nHarvest');
  expect(sealed.includes('Orchard')).toBe(false);
  expect(openLines(bytes, sealed)).toBe('Orchard\nHarvest');
  expect(openLines(Buffer.from('%PDF two'), sealed)).toBeUndefined();
});

it('checks a large PDF against its sealed lines quickly', () => {
  // Hashing is the cost of every candidate in a search: a PDF at the 25 MB limit.
  const bytes = Buffer.alloc(25 * 1024 * 1024, 7);
  const sealed = sealLines(bytes, 'Orchard');
  expect(typicalMs(() => openLines(bytes, sealed), 3)).toBeLessThan(600);
});
