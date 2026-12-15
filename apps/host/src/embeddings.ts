/**
 * Turns text into vectors for search by meaning. The host runs the model
 * itself, so page text never leaves the machine.
 */
export interface Embedder {
  /**
   * Names the model and how its input is prepared. Stored with the vectors:
   * when it changes, everything is embedded again.
   */
  readonly id: string;
  /** Length of every vector. */
  readonly dimensions: number;
  /** One unit-length vector per text, in order. */
  embed(texts: readonly string[]): Promise<Float32Array[]>;
  /** Frees the model. */
  dispose?(): Promise<void>;
}

/**
 * Multilingual (about 50 languages, Dutch and French among them), 384
 * dimensions, about 120 MB quantized. Its scores spread widely, so one
 * threshold separates related text from unrelated text. See DECISIONS.md.
 */
const LOCAL_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const LOCAL_DIMENSIONS = 384;

/** Names the local model and its precision; stored with the vectors. */
export const LOCAL_MODEL_ID = `${LOCAL_MODEL}@q8`;

/**
 * Threads the model may use. Indexing runs in the background and should not
 * take every core away from the rest of the machine.
 */
const MODEL_THREADS = 2;

type FeatureExtractor = (
  texts: string[],
  options: { pooling: 'mean'; normalize: true },
) => Promise<{ dims: number[]; data: Float32Array }>;

/**
 * Runs the local model with transformers.js on onnxruntime-node. The model is
 * downloaded from Hugging Face into `cacheDir` the first time, then loaded
 * from there.
 */
export class LocalEmbedder implements Embedder {
  // Not pinned to a commit: transformers.js 4.3 then goes online on every
  // load, even with the files cached, and offline starts would fail.
  readonly id = LOCAL_MODEL_ID;
  readonly dimensions = LOCAL_DIMENSIONS;
  #cacheDir: string;
  #loading:
    Promise<FeatureExtractor & { dispose(): Promise<void> }> | undefined;
  /**
   * Calls to embed() that have not returned yet, registered before their
   * first await so a shutdown always sees them, loading or extracting.
   */
  #inFlight = new Set<Promise<unknown>>();
  #disposed = false;

  constructor({ cacheDir }: { cacheDir: string }) {
    this.#cacheDir = cacheDir;
  }

  // Not `async`: the call must be registered before its first await.
  embed(texts: readonly string[]): Promise<Float32Array[]> {
    if (this.#disposed) return Promise.reject(new Error('Model is closed'));
    if (texts.length === 0) return Promise.resolve([]);
    const running = this.#run(texts);
    this.#inFlight.add(running);
    const done = () => this.#inFlight.delete(running);
    running.then(done, done);
    return running;
  }

  async #run(texts: readonly string[]): Promise<Float32Array[]> {
    const extract = await this.#model();
    const output = await extract([...texts], {
      pooling: 'mean',
      normalize: true,
    });
    const size = output.dims.at(-1) ?? this.dimensions;
    return texts.map((_, i) => output.data.slice(i * size, (i + 1) * size));
  }

  dispose(): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    this.#disposed = true;
    const loading = this.#loading;
    this.#loading = undefined;
    // Freed once it has arrived and every call has returned, never during a
    // call (that would crash onnxruntime), and without waiting here: a quit
    // must not wait for a model download. No new call is admitted, so the
    // set only shrinks.
    if (loading) {
      void loading.then(
        async (model) => {
          while (this.#inFlight.size > 0) {
            await Promise.allSettled([...this.#inFlight]);
          }
          await model.dispose().catch(() => {});
        },
        () => {},
      );
    }
    return Promise.resolve();
  }

  #model() {
    if (this.#loading) return this.#loading;
    const loading = (async () => {
      // Loaded only when needed: it is large, and tests never use it.
      const { env, pipeline } = await import('@huggingface/transformers');
      env.cacheDir = this.#cacheDir;
      env.allowLocalModels = false;
      const extract = await pipeline('feature-extraction', LOCAL_MODEL, {
        dtype: 'q8',
        session_options: {
          intraOpNumThreads: MODEL_THREADS,
          interOpNumThreads: 1,
        },
      });
      return extract as unknown as FeatureExtractor & {
        dispose(): Promise<void>;
      };
    })();
    this.#loading = loading;
    // A failed load (no network yet) is tried again on the next call.
    loading.catch(() => {
      if (this.#loading === loading) this.#loading = undefined;
    });
    return loading;
  }
}
