import { parentPort, workerData } from 'node:worker_threads';
import type { Embedder } from '../embeddings.ts';
import { serve } from './serve.ts';

/*
 * A stand-in for the model's thread in tests. Like a cold start of the real
 * one, it holds its thread for `blockMs` of plain computing before it answers
 * (and fails when asked for the text "fail").
 */

const { blockMs } = workerData as { blockMs: number };

const standIn: Embedder = {
  id: 'stand-in',
  dimensions: 2,
  embed(texts) {
    const until = Date.now() + blockMs;
    while (Date.now() < until) {
      // Busy on purpose.
    }
    if (texts.includes('fail')) return Promise.reject(new Error('no model'));
    return Promise.resolve(
      texts.map((text) => new Float32Array([text.length, 1])),
    );
  },
};

if (parentPort) serve(standIn, parentPort);
