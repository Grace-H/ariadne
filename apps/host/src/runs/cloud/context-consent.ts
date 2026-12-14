import {
  CLOUD_CONTEXT_VERSION,
  CloudSource,
  type CloudContext,
  type CloudContextSource,
  type CloudHarness,
} from '@ariadne/contracts';
import { and, eq } from 'drizzle-orm';
import type { WorkspaceDb } from '../../db/index.ts';
import { cloudConsents } from '../../db/cloud-consent-schema.ts';
import type { MemoriesPrompt } from '../../project-context/memory.ts';
import type { InstructionsOf, MemoriesOf } from '../session/session-text.ts';

/** How much of a source the approval dialog previews, in characters. */
const PREVIEW_CHARS = 280;

const LABELS: Record<CloudSource, string> = {
  instructions: 'The project’s Instructions',
  personalMemory: 'Your Memory',
  projectMemory: 'The project’s Memory',
};

/** The text of each source a run of project `projectId` would be told. */
function sourceTexts(
  projectId: string,
  of: { instructionsOf: InstructionsOf; memoriesOf: MemoriesOf },
): Partial<Record<CloudSource, string>> {
  const memories: MemoriesPrompt = of.memoriesOf(projectId);
  const found: Partial<Record<CloudSource, string | undefined>> = {
    instructions: of.instructionsOf(projectId)?.text,
    personalMemory: memories.personal?.text,
    projectMemory: memories.project?.text,
  };
  return Object.fromEntries(
    Object.entries(found).filter(([, text]) => text !== undefined),
  );
}

/**
 * What each project approved its cloud runs to be told besides the prompt.
 * Nothing is approved until the user says so, and an approval saved at
 * another version (or before versions) counts for nothing.
 */
export class CloudConsents {
  readonly #db: WorkspaceDb;
  readonly #of: { instructionsOf: InstructionsOf; memoriesOf: MemoriesOf };

  constructor(
    db: WorkspaceDb,
    of: { instructionsOf: InstructionsOf; memoriesOf: MemoriesOf },
  ) {
    this.#db = db;
    this.#of = of;
  }

  /** The sources approved now; null when not asked at this version. */
  approved(projectId: string, harness: CloudHarness): CloudSource[] | null {
    const row = this.#db
      .select()
      .from(cloudConsents)
      .where(
        and(
          eq(cloudConsents.projectId, projectId),
          eq(cloudConsents.harness, harness),
        ),
      )
      .get();
    if (row?.version !== CLOUD_CONTEXT_VERSION) return null;
    try {
      const parsed = CloudSource.array().safeParse(JSON.parse(row.sources));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /** Saves `sources` as approved, at this version. */
  approve(
    projectId: string,
    harness: CloudHarness,
    sources: readonly CloudSource[],
  ): void {
    const row = {
      projectId,
      harness,
      version: CLOUD_CONTEXT_VERSION,
      sources: JSON.stringify([...new Set(sources)]),
    };
    this.#db
      .insert(cloudConsents)
      .values(row)
      .onConflictDoUpdate({
        target: [cloudConsents.projectId, cloudConsents.harness],
        set: { version: row.version, sources: row.sources },
      })
      .run();
  }

  /** What would be sent, with previews, and what was approved. */
  context(projectId: string, harness: CloudHarness): CloudContext {
    const texts = sourceTexts(projectId, this.#of);
    const available: CloudContextSource[] = CloudSource.options.flatMap(
      (source) => {
        const text = texts[source];
        return text === undefined
          ? []
          : [
              {
                source,
                label: LABELS[source],
                chars: text.length,
                preview: text.slice(0, PREVIEW_CHARS),
              },
            ];
      },
    );
    return { available, approved: this.approved(projectId, harness) };
  }
}
