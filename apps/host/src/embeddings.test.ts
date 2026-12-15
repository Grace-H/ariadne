import { beforeEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => {
  const make = () => {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => (open = resolve));
    return { promise, open };
  };
  return {
    make,
    log: [] as string[],
    load: make(),
    extract: make(),
    loads: 0,
    failLoad: false,
  };
});

vi.mock('@huggingface/transformers', () => ({
  env: {},
  pipeline: async () => {
    gate.loads++;
    if (gate.failLoad) throw new Error('offline');
    gate.log.push('load');
    await gate.load.promise;
    const extract = async () => {
      gate.log.push('extract-start');
      await gate.extract.promise;
      gate.log.push('extract-end');
      return { dims: [1, 2], data: new Float32Array([1, 0]) };
    };
    extract.dispose = async () => {
      gate.log.push('dispose');
    };
    return extract;
  },
}));

import { LocalEmbedder } from './embeddings.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('LocalEmbedder shutdown', () => {
  beforeEach(() => {
    gate.log.length = 0;
    gate.loads = 0;
    gate.failLoad = false;
    gate.load = gate.make();
    gate.extract = gate.make();
  });

  it('closed while the model loads: the run finishes before disposal', async () => {
    const embedder = new LocalEmbedder({ cacheDir: '/tmp/none' });
    const result = embedder.embed(['a']);
    await settle();
    await embedder.dispose();
    gate.load.open();
    await settle();
    expect(gate.log).toEqual(['load', 'extract-start']);
    gate.extract.open();
    await result;
    await settle();
    expect(gate.log).toEqual([
      'load',
      'extract-start',
      'extract-end',
      'dispose',
    ]);
  });

  it('closed between load and extraction, and during it', async () => {
    const embedder = new LocalEmbedder({ cacheDir: '/tmp/none' });
    gate.load.open();
    const result = embedder.embed(['a']);
    await settle();
    await embedder.dispose();
    await embedder.dispose();
    await settle();
    expect(gate.log).toEqual(['load', 'extract-start']);
    gate.extract.open();
    await result;
    await settle();
    expect(gate.log.filter((entry) => entry === 'dispose')).toHaveLength(1);
    expect(gate.log.at(-1)).toBe('dispose');
  });

  it('refuses work after disposal without loading the model again', async () => {
    const embedder = new LocalEmbedder({ cacheDir: '/tmp/none' });
    await embedder.dispose();
    await expect(embedder.embed(['a'])).rejects.toThrow('closed');
    expect(gate.loads).toBe(0);
  });

  it('waits for every overlapping call before disposing', async () => {
    const embedder = new LocalEmbedder({ cacheDir: '/tmp/none' });
    gate.load.open();
    const first = embedder.embed(['a']);
    const second = embedder.embed(['b']);
    await settle();
    await embedder.dispose();
    gate.extract.open();
    await Promise.all([first, second]);
    await settle();
    expect(gate.log.filter((entry) => entry === 'extract-end')).toHaveLength(2);
    expect(gate.log.at(-1)).toBe('dispose');
  });

  it('closed while the load fails: nothing is disposed', async () => {
    gate.failLoad = true;
    const embedder = new LocalEmbedder({ cacheDir: '/tmp/none' });
    const result = embedder.embed(['a']);
    await settle();
    await embedder.dispose();
    await expect(result).rejects.toThrow('offline');
    await settle();
    expect(gate.log).toEqual([]);
  });
});
