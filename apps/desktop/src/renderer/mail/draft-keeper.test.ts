import type { MailDraft, MailDraftFields } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDraftKeeper, KEEP_AFTER_MS } from './draft-keeper.ts';

const ID = '0c0d5a4e-8f53-4f5e-9a0e-5b8f3d2c1a00';
const empty: MailDraftFields = {
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  text: '',
};

function setUp() {
  let fields = { ...empty };
  let answer: (() => void) | undefined;
  const save = vi.fn(
    (draft: MailDraftFields & { id?: string }) =>
      new Promise<MailDraft>((resolve) => {
        answer = () =>
          resolve({
            ...draft,
            id: draft.id ?? ID,
            writtenBy: null,
            updatedAt: '2026-12-10T10:00:00.000Z',
          });
      }),
  );
  const remove = vi.fn(() => Promise.resolve(null));
  const onError = vi.fn();
  const keeper = createDraftKeeper({
    save,
    remove,
    typed: () => fields,
    onError,
  });
  return {
    keeper,
    save,
    remove,
    onError,
    type: (text: string) => (fields = { ...fields, text }),
    answer: () => answer?.(),
  };
}

afterEach(() => vi.useRealTimers());

describe('createDraftKeeper', () => {
  it('keeps a moment after typing stops, and nothing for empty fields', () => {
    vi.useFakeTimers();
    const app = setUp();
    app.keeper.typed();
    vi.advanceTimersByTime(KEEP_AFTER_MS);
    expect(app.save).not.toHaveBeenCalled();
    app.type('Hello');
    app.keeper.typed();
    vi.advanceTimersByTime(KEEP_AFTER_MS - 1);
    expect(app.save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    return vi.waitFor(() =>
      expect(app.save).toHaveBeenCalledWith({ ...empty, text: 'Hello' }),
    );
  });

  it('waits for a save on its way, then changes the draft it made', async () => {
    const app = setUp();
    app.type('One');
    app.keeper.flush();
    app.type('Two');
    app.keeper.flush();
    await vi.waitFor(() => expect(app.save).toHaveBeenCalledTimes(1));
    app.answer();
    await vi.waitFor(() => expect(app.save).toHaveBeenCalledTimes(2));
    expect(app.save).toHaveBeenLastCalledWith({
      ...empty,
      text: 'Two',
      id: ID,
    });
    app.answer();
    await app.keeper.settle();
    expect(app.keeper.id()).toBe(ID);
  });

  it('throws away a draft whose first save is still on its way', async () => {
    const app = setUp();
    app.type('Oops');
    app.keeper.flush();
    app.keeper.discard();
    expect(app.keeper.id()).toBeUndefined();
    await vi.waitFor(() => expect(app.save).toHaveBeenCalled());
    app.answer();
    await vi.waitFor(() => expect(app.remove).toHaveBeenCalledWith(ID));
    expect(app.keeper.id()).toBeUndefined();
  });

  it('saves nothing for a loaded draft until it changes', async () => {
    const app = setUp();
    app.type('Kept');
    app.keeper.follow(ID, { ...empty, text: 'Kept' });
    await app.keeper.settle();
    expect(app.save).not.toHaveBeenCalled();
    expect(app.keeper.id()).toBe(ID);
  });

  it('says whether the workspace holds the fields, and keeps an unchanged mail again after a failed save (#1385)', async () => {
    const app = setUp();
    app.type('Hello');
    const settled = app.keeper.settle();
    let done = false;
    void settled.then(() => (done = true));
    await vi.waitFor(() => expect(app.save).toHaveBeenCalledTimes(1));
    expect(done).toBe(false);
    app.answer();
    expect(await settled).toBe(true);

    app.save.mockImplementationOnce(() => Promise.reject(new Error('Away')));
    app.type('Hello again');
    expect(await app.keeper.settle()).toBe(false);
    expect(app.onError).toHaveBeenCalledOnce();
    // Nothing changed since, and the same fields go again.
    const retry = app.keeper.settle();
    await vi.waitFor(() => expect(app.save).toHaveBeenCalledTimes(3));
    expect(app.save).toHaveBeenLastCalledWith({
      ...empty,
      text: 'Hello again',
      id: ID,
    });
    app.answer();
    expect(await retry).toBe(true);
  });
});
