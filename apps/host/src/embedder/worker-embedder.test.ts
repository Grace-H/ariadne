import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { WorkerEmbedder } from './worker-embedder.ts';

const entry = fileURLToPath(new URL('./stand-in-worker.ts', import.meta.url));

function embedder(blockMs: number): WorkerEmbedder {
  return new WorkerEmbedder({
    entry,
    workerData: { blockMs },
    id: 'stand-in',
    dimensions: 2,
  });
}

const open: WorkerEmbedder[] = [];
let opened: OpenedDatabase | undefined;
afterEach(async () => {
  for (const one of open.splice(0)) await one.dispose();
  opened?.close();
  opened = undefined;
});
const make = (blockMs: number) => {
  const one = embedder(blockMs);
  open.push(one);
  return one;
};

describe('WorkerEmbedder', () => {
  it('returns one vector per text, in order', async () => {
    const vectors = await make(0).embed(['a', 'bbb']);
    expect(vectors.map((v) => [...v])).toEqual([
      [1, 1],
      [3, 1],
    ]);
  });

  it('fails a call with the reason, then still answers the next', async () => {
    const one = make(0);
    await expect(one.embed(['fail'])).rejects.toThrow('no model');
    expect((await one.embed(['ok']))[0]?.[0]).toBe(2);
  });

  it('starts no thread until the first call', async () => {
    const one = make(0);
    expect(await one.embed([])).toEqual([]);
  });

  it('refuses calls after dispose and fails those still waiting', async () => {
    const one = make(300);
    const waiting = one.embed(['a']);
    const failed = expect(waiting).rejects.toThrow('Model is closed');
    await one.dispose();
    await failed;
    await expect(one.embed(['b'])).rejects.toThrow('Model is closed');
  });

  // The cold start of the real model held the host's main thread for seconds
  // (#1592); in its own thread, the host keeps answering meanwhile.
  it('keeps the host answering while the model is busy', async () => {
    opened = openDatabase(':memory:');
    const pages = new PageStore(opened.db);
    const one = make(1200);
    const busy = one.embed(['cold start']);
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10);
    let created = 0;
    const until = Date.now() + 600;
    while (Date.now() < until) {
      pages.create(null, `Page ${created}`);
      created++;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    clearInterval(timer);
    // Blocked, the timer would have run a handful of times in those 600 ms.
    expect(ticks).toBeGreaterThan(20);
    expect(created).toBeGreaterThan(15);
    await busy;
  });
});
