import { describe, expect, it } from 'vitest';
import { CLAUDE_MODELS, ModelId } from './models.ts';

describe('ModelId', () => {
  it.each(['opus[1m]', 'sonnet[1m]'])(
    'accepts %s unchanged even in the fallback list',
    (id) => {
      expect(ModelId.parse(id)).toBe(id);
      expect(CLAUDE_MODELS.map((model) => model.id)).toContain(id);
    },
  );

  it.each([
    'haiku[1m]',
    'other[1m]',
    'opus[1M]',
    'opus[2m]',
    'opus[]',
    'opus[1m',
    'opus[1m][1m]',
    'sonnet[1m]extra',
    'x/opus[1m]',
    '../opus',
    'a//b',
    '--model',
    'a b',
    'a'.repeat(101),
  ])('refuses %s', (id) => {
    expect(ModelId.safeParse(id).success).toBe(false);
  });
});
