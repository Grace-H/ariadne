/** What the host and the embedding thread say to each other. */

export type EmbedAsk =
  | { type: 'embed'; id: number; texts: string[] }
  /** Free the model once the calls running have returned, then end. */
  | { type: 'dispose' };

export type EmbedAnswer =
  | { type: 'done'; id: number; vectors: Float32Array[] }
  | { type: 'failed'; id: number; message: string };

/** What the thread starts with. */
export interface EmbedWorkerData {
  cacheDir: string;
}
