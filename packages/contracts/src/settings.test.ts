import { expect, it } from 'vitest';
import { FontFamily } from './settings.ts';

it('refuses font names that could leave their quoted CSS string', () => {
  for (const name of ['x";}', 'x\\', 'x;color:red', 'x}', 'x\n', '</style>']) {
    expect(FontFamily.safeParse(name).success).toBe(false);
  }
  expect(FontFamily.safeParse('Fira Sans').success).toBe(true);
  // A combining mark belongs to a name (a decomposed accent).
  expect(FontFamily.safeParse('Cafe\u0301 Sans').success).toBe(true);
});
