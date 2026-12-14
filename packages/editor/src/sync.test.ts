import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  fromBase64,
  toBase64,
  UpdateBatcher,
  UpdateTooLargeError,
} from './sync.ts';

describe('base64', () => {
  it('round-trips bytes, including large ones', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});

describe('UpdateBatcher', () => {
  it('sends many edits as one merged update', async () => {
    const doc = new Y.Doc();
    const sent: Uint8Array[] = [];
    const batcher = new UpdateBatcher(doc, async (u) => void sent.push(u), {
      delayMs: 1000,
    });
    doc.getText('t').insert(0, 'a');
    doc.getText('t').insert(1, 'b');
    doc.getText('t').insert(2, 'c');
    await batcher.flush();
    expect(sent).toHaveLength(1);

    const copy = new Y.Doc();
    Y.applyUpdate(copy, sent[0]!);
    expect(copy.getText('t').toString()).toBe('abc');
    batcher.destroy();
  });

  it('does not echo updates from the remote origin', async () => {
    const doc = new Y.Doc();
    const sent: Uint8Array[] = [];
    const remote = Symbol('host');
    const batcher = new UpdateBatcher(doc, async (u) => void sent.push(u), {
      remoteOrigin: remote,
    });
    const other = new Y.Doc();
    other.getText('t').insert(0, 'from host');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), remote);
    await batcher.flush();
    expect(sent).toHaveLength(0);
    batcher.destroy();
  });

  it('keeps edits after a failed send and sends them next time', async () => {
    const doc = new Y.Doc();
    let fail = true;
    const sent: Uint8Array[] = [];
    const batcher = new UpdateBatcher(doc, async (u) => {
      if (fail) throw new Error('offline');
      sent.push(u);
    });
    doc.getText('t').insert(0, 'kept');
    await expect(batcher.flush()).rejects.toThrow('offline');
    expect(batcher.dirty).toBe(true);
    fail = false;
    await batcher.flush();
    const copy = new Y.Doc();
    Y.applyUpdate(copy, sent[0]!);
    expect(copy.getText('t').toString()).toBe('kept');
    batcher.destroy();
  });

  it('splits a large backlog into sends under the size limit, in order', async () => {
    const doc = new Y.Doc();
    const sizes: number[] = [];
    const copy = new Y.Doc();
    const batcher = new UpdateBatcher(
      doc,
      async (u) => {
        sizes.push(u.length);
        Y.applyUpdate(copy, u);
      },
      { maxBytes: 2000, delayMs: 10_000 },
    );
    for (let i = 0; i < 10; i++)
      doc.getText('t').insert(i * 500, 'x'.repeat(500));
    await batcher.flush();
    expect(sizes.length).toBeGreaterThan(1);
    expect(copy.getText('t').toString()).toBe('x'.repeat(5000));
    expect(batcher.dirty).toBe(false);
    batcher.destroy();
  });

  it('reports a failed timed send instead of leaving it unhandled', async () => {
    const doc = new Y.Doc();
    const errors: unknown[] = [];
    const batcher = new UpdateBatcher(
      doc,
      async () => {
        throw new Error('offline');
      },
      { delayMs: 5, onError: (e) => errors.push(e) },
    );
    doc.getText('t').insert(0, 'x');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(errors).toHaveLength(1);
    expect(batcher.dirty).toBe(true);
    batcher.destroy();
  });

  it('reports idle only once everything is sent', async () => {
    const doc = new Y.Doc();
    const dirtyDuringSend: boolean[] = [];
    const idle: boolean[] = [];
    const batcher: UpdateBatcher = new UpdateBatcher(
      doc,
      async () => void dirtyDuringSend.push(batcher.dirty),
      { delayMs: 1000, onIdle: () => idle.push(batcher.dirty) },
    );
    doc.getText('t').insert(0, 'a');
    await batcher.flush();
    expect(dirtyDuringSend).toEqual([true]);
    expect(idle).toEqual([false]);
    batcher.destroy();
  });

  describe('with a size limit', () => {
    const LIMIT = 2000;
    /** A host that refuses what is over the limit, like the real one. */
    function setup() {
      const host = new Y.Doc();
      const doc = new Y.Doc();
      const sent: number[] = [];
      const errors: unknown[] = [];
      const batcher = new UpdateBatcher(
        doc,
        async (update) => {
          sent.push(update.length);
          if (update.length > LIMIT) throw new Error('invalid_params');
          Y.applyUpdate(host, update);
        },
        {
          delayMs: 1000,
          maxUpdateBytes: LIMIT,
          onError: (e) => errors.push(e),
        },
      );
      return { host, doc, batcher, sent, errors };
    }
    const noise = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        String.fromCharCode(33 + (i % 90)),
      ).join('');

    it('sends an edit just under the limit', async () => {
      const { doc, host, batcher } = setup();
      doc.getText('t').insert(0, noise(1500));
      await batcher.flush();
      expect(host.getText('t').length).toBe(1500);
      batcher.destroy();
    });

    it('refuses an edit over the limit without sending it, and keeps it', async () => {
      const { doc, batcher, sent } = setup();
      doc.getText('t').insert(0, noise(5000));
      await expect(batcher.flush()).rejects.toBeInstanceOf(UpdateTooLargeError);
      expect(sent).toEqual([]);
      expect(batcher.dirty).toBe(true);
      expect(doc.getText('t').length).toBe(5000);
      batcher.destroy();
    });

    it('saves again once the oversized text is deleted', async () => {
      const { doc, host, batcher, sent } = setup();
      doc.getText('t').insert(0, noise(5000));
      await expect(batcher.flush()).rejects.toBeInstanceOf(UpdateTooLargeError);
      doc.getText('t').delete(0, 5000);
      doc.getText('t').insert(0, 'small');
      await batcher.flush();
      expect(host.getText('t').toString()).toBe('small');
      expect(sent.every((n) => n <= LIMIT)).toBe(true);
      expect(batcher.dirty).toBe(false);
      batcher.destroy();
    });

    it('keeps what the host already has out of the replacement update', async () => {
      const { doc, host, batcher } = setup();
      doc.getText('t').insert(0, noise(1500));
      await batcher.flush();
      doc.getText('t').insert(0, noise(5000));
      await expect(batcher.flush()).rejects.toBeInstanceOf(UpdateTooLargeError);
      doc.getText('t').delete(0, 5000);
      await batcher.flush();
      expect(host.getText('t').toString()).toBe(noise(1500));
      batcher.destroy();
    });
  });
});
