import { parentPort, workerData } from 'node:worker_threads';
import { LocalEmbedder } from '../embeddings.ts';
import type { EmbedWorkerData } from './protocol.ts';
import { serve } from './serve.ts';

/*
 * Runs the search model in a thread of its own. Loading it (the transformers
 * and onnxruntime code, the model file, its first session) and tokenizing
 * text all run JavaScript or native start-up work that can hold a thread for
 * seconds on a cold machine (#1592), and that must never be the host's main
 * thread, which answers every call from the window.
 */

if (parentPort) {
  serve(new LocalEmbedder(workerData as EmbedWorkerData), parentPort);
}
