import { RepositoryClone } from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { repositoryClones } from '../db/project-context-schema.ts';

/** A clone as kept in the workspace, with what a restart needs to clean up. */
export interface LedgerEntry {
  clone: RepositoryClone;
  /** The folder Git was writing into, if the clone had not moved in yet. */
  staging: string | null;
  setup: boolean;
}

/**
 * The clones under way and those Ariadne stopped (#1202), kept in the
 * workspace: the next start finds a clone that a crash or an update cut
 * short, removes what it wrote and says so. A clone that ends any other
 * way is taken out.
 */
export class CloneLedger {
  readonly #db: WorkspaceDb;

  constructor(db: WorkspaceDb) {
    this.#db = db;
  }

  /** Every kept clone; one whose record can't be read is dropped. */
  load(): LedgerEntry[] {
    const entries: LedgerEntry[] = [];
    for (const row of this.#db.select().from(repositoryClones).all()) {
      const parsed = RepositoryClone.safeParse(parseJson(row.record));
      if (parsed.success)
        entries.push({
          clone: parsed.data,
          staging: row.staging,
          setup: row.setup,
        });
      else this.remove(row.id);
    }
    return entries;
  }

  save({ clone, staging, setup }: LedgerEntry): void {
    const values = { record: JSON.stringify(clone), staging, setup };
    this.#db
      .insert(repositoryClones)
      .values({ id: clone.id, ...values })
      .onConflictDoUpdate({ target: repositoryClones.id, set: values })
      .run();
  }

  remove(id: string): void {
    this.#db.delete(repositoryClones).where(eq(repositoryClones.id, id)).run();
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
