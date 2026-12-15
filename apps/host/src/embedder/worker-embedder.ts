import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  LOCAL_DIMENSIONS,
  LOCAL_MODEL_ID,
  type Embedder,
} from '../embeddings.ts';
import type { EmbedAnswer, EmbedAsk, EmbedWorkerData } from './protocol.ts';

/**
 * The model's code: next to this module in the repository, and next to the
 * host's bundle (`main.mjs`) in the packaged app, which bundles it apart.
 */
const WORKER_ENTRY = fileURLToPath(
  import.meta.url.endsWith('.ts')
    ? new URL('./worker.ts', import.meta.url)
    : new URL('./embedder-worker.mjs', import.meta.url),
);

/** Longest a closing host leaves the thread to free the model. */
const DISPOSE_GRACE_MS = 5000;

interface Waiting {
  resolve(vectors: Float32Array[]): void;
  reject(error: Error): void;
}

export interface WorkerEmbedderOptions {
  /** The thread's code; the real model's unless a test stands in. */
  entry?: string;
  workerData: object;
  id: string;
  dimensions: number;
}

/**
 * An `Embedder` whose model lives in a worker thread, started by the first
 * `embed`. The host's main thread only passes text and vectors along, so
 * nothing the model does can hold up a call from the window. A thread that
 * dies fails the calls waiting on it and is started again by the next one,
 * the way a model that failed to download is tried again.
 */
export class WorkerEmbedder implements Embedder {
  readonly id: string;
  readonly dimensions: number;
  #entry: string;
  #workerData: object;
  #worker: Worker | undefined;
  #waiting = new Map<number, Waiting>();
  #next = 0;
  #disposed = false;

  constructor(options: WorkerEmbedderOptions) {
    this.id = options.id;
    this.dimensions = options.dimensions;
    this.#entry = options.entry ?? WORKER_ENTRY;
    this.#workerData = options.workerData;
  }

  embed(texts: readonly string[]): Promise<Float32Array[]> {
    if (this.#disposed) return Promise.reject(new Error('Model is closed'));
    if (texts.length === 0) return Promise.resolve([]);
    const worker = this.#start();
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      const ask: EmbedAsk = { type: 'embed', id, texts: [...texts] };
      worker.postMessage(ask);
    });
  }

  dispose(): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    this.#disposed = true;
    const worker = this.#worker;
    this.#worker = undefined;
    this.#failAll(new Error('Model is closed'));
    if (worker) {
      const ask: EmbedAsk = { type: 'dispose' };
      worker.postMessage(ask);
      // Not waited for: a quit must not wait for a model download. The thread
      // ends itself once the model is freed; this is for one that never does.
      setTimeout(() => void worker.terminate(), DISPOSE_GRACE_MS).unref();
    }
    return Promise.resolve();
  }

  #start(): Worker {
    if (this.#worker) return this.#worker;
    const worker = new Worker(this.#entry, {
      workerData: this.#workerData,
      // The host's own flags (Vitest's among them) are not for it.
      execArgv: [],
    });
    worker.on('message', (answer: EmbedAnswer) => this.#answer(answer));
    const gone = (error: Error) => {
      if (this.#worker === worker) this.#worker = undefined;
      this.#failAll(error);
    };
    worker.on('error', (error: Error) => gone(error));
    worker.on('exit', () => gone(new Error('The search model stopped')));
    // The model never keeps the host (or a test) alive.
    worker.unref();
    this.#worker = worker;
    return worker;
  }

  #answer(answer: EmbedAnswer): void {
    const call = this.#waiting.get(answer.id);
    if (!call) return;
    this.#waiting.delete(answer.id);
    if (answer.type === 'done') call.resolve(answer.vectors);
    else call.reject(new Error(answer.message));
  }

  #failAll(error: Error): void {
    const calls = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const call of calls) call.reject(error);
  }
}

/** The local model, run in a worker thread that keeps its files in `cacheDir`. */
export function localWorkerEmbedder({
  cacheDir,
}: {
  cacheDir: string;
}): WorkerEmbedder {
  const data: EmbedWorkerData = { cacheDir };
  return new WorkerEmbedder({
    workerData: data,
    id: LOCAL_MODEL_ID,
    dimensions: LOCAL_DIMENSIONS,
  });
}
