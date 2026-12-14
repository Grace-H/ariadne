// @vitest-environment happy-dom
import type { ConversationMessage } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  memorySuggestions,
  type MemoryRowOptions,
} from './memory-suggestions.ts';

const saved = {
  id: 2,
  role: 'assistant',
  text: 'Noted.',
  memory: [
    {
      text: 'The jam ends on Sunday.',
      status: 'saved',
      scope: 'project',
      pageId: 'page-game',
    },
  ],
} as unknown as ConversationMessage;

describe('memorySuggestions', () => {
  it('opens the page a fact was saved to, whatever project the chat is in now', () => {
    const openMemory = vi.fn();
    const [refs] = memorySuggestions(saved, {
      openMemory,
      memoryScopes: new Map(),
      // The chat has since moved to another project.
      projectId: () => 'other',
    } as unknown as MemoryRowOptions);
    refs!.querySelector<HTMLButtonElement>('button')!.click();
    expect(openMemory).toHaveBeenCalledWith('project', 'other', 'page-game');
  });
});
