import type { Conversation, Project } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { OpenConversation } from '../state/conversation-state.ts';
import { hostActions } from './host-actions.ts';

const ID = '00000000-0000-4000-8000-0000000000a1';

const project = (id: string) => ({ id, name: id }) as unknown as Project;

describe('sending a question', () => {
  it('asks in the project chosen at Send, even if another is chosen during the save', async () => {
    let chosen: Project = project('work');
    let finishSave!: () => void;
    const saving = new Promise<void>((resolve) => (finishSave = resolve));
    const call = vi.fn(() =>
      Promise.resolve({ id: ID, status: 'answering' } as Conversation),
    );
    const actions = hostActions(
      { call: call as never },
      {
        open: () => new OpenConversation(ID, true),
        took: () => {},
        onError: (error) => {
          throw error;
        },
        aboutPage: () => saving.then(() => ({ id: 'page-in-work' })),
        projects: { chosen: () => chosen, all: () => [chosen] },
      },
    );
    const sending = actions.send('Summarise', undefined, [], undefined);
    chosen = project('personal');
    finishSave();
    expect(await sending).toBe(true);
    expect(call).toHaveBeenCalledWith(
      'conversations.send',
      expect.objectContaining({
        projectId: 'work',
        page: { id: 'page-in-work' },
      }),
    );
  });
});
