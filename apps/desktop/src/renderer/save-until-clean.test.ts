import { describe, expect, it } from 'vitest';
import { saveUntilClean } from './save-until-clean.ts';

describe('saveUntilClean', () => {
  it('stops after one round when nothing is left', async () => {
    let rounds = 0;
    const ok = await saveUntilClean(
      async () => (rounds += 1) > 0,
      () => true,
    );
    expect(ok).toBe(true);
    expect(rounds).toBe(1);
  });

  it('saves again for a title typed while the first was on its way', async () => {
    const pending = new Map([['a', 'one']]);
    const stored: string[] = [];
    let rounds = 0;
    const ok = await saveUntilClean(
      async () => {
        rounds += 1;
        const title = pending.get('a')!;
        // The user types a second title while the first is being stored.
        if (rounds === 1) pending.set('a', 'two');
        stored.push(title);
        if (pending.get('a') === title) pending.delete('a');
        return true;
      },
      () => pending.size === 0,
    );
    expect(ok).toBe(true);
    expect(stored).toEqual(['one', 'two']);
  });

  it('is false when a round fails', async () => {
    expect(
      await saveUntilClean(
        async () => false,
        () => true,
      ),
    ).toBe(false);
  });

  it('is false when edits never stop arriving', async () => {
    let rounds = 0;
    const ok = await saveUntilClean(
      async () => (rounds += 1) > 0,
      () => false,
    );
    expect(ok).toBe(false);
    expect(rounds).toBe(5);
  });
});
