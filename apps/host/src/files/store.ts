import {
  MAX_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  sniffFileType,
  sniffImageType,
  StoredFileType,
  type FileId,
  type ImageType,
  type StoredFile,
} from '@ariadne/contracts';
import { eq, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import type { WorkspaceDb } from '../db/index.ts';
import { files } from '../db/schema.ts';
import { RpcError } from '../rpc.ts';

/** Part of a stored file, and what the whole file is. */
export interface FileSlice {
  type: StoredFileType;
  size: number;
  data: Uint8Array;
}

/** Most repeated stores remembered; the oldest go first. */
export const MAX_STORED_AT = 512;

/**
 * Stored files: images pasted into pages and any other file put in one.
 * The same bytes keep one row, and the type always comes from the bytes.
 */
export class FileStore {
  #db: WorkspaceDb;
  /** When the same bytes as a stored file were last stored again, in this run. */
  readonly #storedAt = new Map<string, number>();
  readonly #now: () => number;

  constructor(db: WorkspaceDb, now: () => number = () => Date.now()) {
    this.#db = db;
    this.#now = now;
  }

  /**
   * Whether this file was stored less than `ms` ago, as new bytes (pass the
   * file's `createdAt`, which survives a restart) or as the same bytes again
   * (a picture pasted once more): a page is likely about to use it, though
   * its edit has not reached the host yet.
   */
  storedWithin(id: string, ms: number, createdAt: string): boolean {
    const now = this.#now();
    const again = this.#storedAt.get(id);
    if (again !== undefined) {
      if (now - again < ms) return true;
      // Expired: forget it, so the map stays small.
      this.#storedAt.delete(id);
    }
    const created = Date.parse(createdAt);
    return Number.isFinite(created) && now - created < ms;
  }

  #remember(id: string): void {
    // Re-set moves it to the newest end of the map's order.
    this.#storedAt.delete(id);
    this.#storedAt.set(id, this.#now());
    while (this.#storedAt.size > MAX_STORED_AT) {
      const oldest = this.#storedAt.keys().next().value;
      if (oldest === undefined) break;
      this.#storedAt.delete(oldest);
    }
  }

  /** How many repeated stores are remembered. */
  get rememberedStores(): number {
    return this.#storedAt.size;
  }

  /** Stores an image and returns its id. The bytes must be that type. */
  put(type: ImageType, bytes: Uint8Array): string {
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) {
      throw new RpcError('bad_request', 'File is empty or too large');
    }
    // Trust the bytes, not the label: the type decides how it is served.
    if (sniffImageType(bytes) !== type) {
      throw new RpcError('bad_request', `Not a valid ${type} file`);
    }
    return this.store(bytes).id;
  }

  /** Stores a file of any type and says what it turned out to be. */
  store(bytes: Uint8Array): StoredFile {
    if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
      throw new RpcError('bad_request', 'File is empty or too large');
    }
    const type = sniffFileType(bytes);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return this.#db.transaction((tx) => {
      const existing = tx
        .select({ id: files.id, type: files.type, size: files.size })
        .from(files)
        .where(eq(files.sha256, sha256))
        .get();
      if (existing) {
        this.#remember(existing.id);
        return { ...existing, type: StoredFileType.parse(existing.type) };
      }
      const id = randomUUID();
      tx.insert(files)
        .values({
          id,
          type,
          size: bytes.length,
          sha256,
          data: Buffer.from(bytes),
          createdAt: new Date(this.#now()).toISOString(),
        })
        .run();
      return { id, type, size: bytes.length };
    });
  }

  /** What a stored file is, or undefined when there is no such file. */
  info(id: FileId): StoredFile | undefined {
    const row = this.#db
      .select({ id: files.id, type: files.type, size: files.size })
      .from(files)
      .where(eq(files.id, id))
      .get();
    return row && { ...row, type: StoredFileType.parse(row.type) };
  }

  /** Up to `length` bytes of a file from `offset`; none past its end. */
  read(id: FileId, offset: number, length: number): FileSlice {
    const row = this.#db
      .select({
        type: files.type,
        size: files.size,
        data: sql<Buffer>`substr(${files.data}, ${offset + 1}, ${length})`,
      })
      .from(files)
      .where(eq(files.id, id))
      .get();
    if (!row) throw new RpcError('bad_request', 'File not found');
    return {
      type: StoredFileType.parse(row.type),
      size: row.size,
      data: new Uint8Array(row.data),
    };
  }
}
