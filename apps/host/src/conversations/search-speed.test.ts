import { describe, expect, it } from 'vitest';
import { typicalMs } from '../../../../test-fixtures/timing.ts';
import {
  conversation,
  database,
  message,
  search,
  useConversationSearch,
} from './search-test-setup.ts';

useConversationSearch();

describe('ConversationSearch at scale', () => {
  it('searches 20,000 messages in 2,000 conversations quickly', () => {
    const sqlite = database.db.$client;
    const words = ['rope', 'lantern', 'harness', 'bowline', 'camp', 'river'];
    sqlite.transaction(() => {
      for (let c = 0; c < 2000; c++) {
        const id = `00000000-0000-4000-8000-${String(c).padStart(12, '0')}`;
        conversation(id, `Plan ${String(c)}`, '2026-12-01T10:00:00.000Z');
        for (let m = 0; m < 10; m++)
          message(
            id,
            `Take the ${words[(c + m) % words.length] ?? ''} along, number ${String(m)}.`,
          );
      }
    })();
    const slowest = Math.max(
      ...['rope', 'lantern camp', 'bow', 'plan 19'].map((query) =>
        typicalMs(() => {
          expect(search.search({ query, limit: 50 }).length).toBe(50);
        }),
      ),
    );
    expect(slowest).toBeLessThan(100);
  });
});
