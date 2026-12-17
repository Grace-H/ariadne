import {
  completeLimitOrder,
  DEFAULT_LIMIT_ORDER,
  FIRST_IDENTITY_NAME,
  IdentityHarness,
  isAddedConnection,
  MAX_IDENTITIES,
  OWN_CONNECTIONS,
  type Identity,
  type IdentityConnections,
  type IdentityConnectionsPatch,
  type IdentityGit,
  type IdentityLimitsPatch,
  type IdentitySetup,
  LimitOrder,
  LimitPolicy,
} from '@ariadne/contracts';
import { and, eq, inArray, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { ConnectionFinder } from '../ai/sign-in-folder.ts';
import { identities } from '../db/identities-schema.ts';
import type { WorkspaceDb } from '../db/index.ts';
import { agentRuns, workspaceMeta } from '../db/schema.ts';
import { runSchedules } from '../db/schedules-schema.ts';
import { RpcError } from '../rpc.ts';

/** Where the default identity's id is kept. */
const DEFAULT_KEY = 'identities.default';

type GitPatch = { [K in keyof IdentityGit]?: IdentityGit[K] | undefined };
type Row = typeof identities.$inferSelect;

/**
 * Identities, kept in `identities`, and which one is the default. There is
 * always at least one: the first read makes "Personal" on each tool's own
 * connection, so a workspace from before identities works as it did.
 */
export class IdentityStore {
  readonly #db: WorkspaceDb;
  readonly #connections: ConnectionFinder;
  readonly #now: () => Date;

  constructor({
    db,
    connections,
    now = () => new Date(),
  }: {
    db: WorkspaceDb;
    /** The connections the user added, which an identity may pick. */
    connections: ConnectionFinder;
    now?: () => Date;
  }) {
    this.#db = db;
    this.#connections = connections;
    this.#now = now;
  }

  /** Every identity, oldest first, and the default one's id. */
  setup(): IdentitySetup {
    return this.#db.transaction(() => {
      const rows = this.#rows();
      if (rows.length === 0) {
        const first = this.#insert(FIRST_IDENTITY_NAME, OWN_CONNECTIONS);
        this.#setDefault(first.id);
        return { identities: [toIdentity(first)], defaultId: first.id };
      }
      const stored = this.#db
        .select({ value: workspaceMeta.value })
        .from(workspaceMeta)
        .where(eq(workspaceMeta.key, DEFAULT_KEY))
        .get()?.value;
      const defaultId = rows.some((row) => row.id === stored)
        ? stored!
        : rows[0]!.id;
      if (defaultId !== stored) this.#setDefault(defaultId);
      return { identities: rows.map(toIdentity), defaultId };
    });
  }

  /**
   * The identity `identityId` names, or the default one when it is null or
   * gone: who a project works as.
   */
  resolve(identityId: string | null): Identity {
    const { identities: all, defaultId } = this.setup();
    return (
      all.find((identity) => identity.id === identityId) ??
      all.find((identity) => identity.id === defaultId)!
    );
  }

  /** Explicit choices must never fall back to the default. */
  require(id: string): Identity {
    return toIdentity(this.#require(id));
  }

  /** Whether identity `id` exists. */
  has(id: string): boolean {
    return this.#find(id) !== undefined;
  }

  add(name: string, connections?: IdentityConnections): IdentitySetup {
    const { identities: all } = this.setup();
    if (all.length >= MAX_IDENTITIES)
      throw new RpcError(
        'bad_request',
        `Ariadne keeps at most ${MAX_IDENTITIES} identities. Delete one first.`,
      );
    this.#refuseTaken(name);
    this.#checkConnections(connections ?? OWN_CONNECTIONS);
    this.#insert(name, connections);
    return this.setup();
  }

  update(
    id: string,
    {
      name,
      connections,
      git,
      browserProfile,
      limits,
    }: {
      name?: string | undefined;
      connections?: IdentityConnectionsPatch | undefined;
      /** Git and GitHub fields to change; those left out stay. */
      git?: GitPatch | undefined;
      /** Where its agents browse; null follows Settings › Browser. */
      browserProfile?: string | null | undefined;
      /** What its runs do when their plan runs out; only what is given changes. */
      limits?: IdentityLimitsPatch | undefined;
    },
  ): IdentitySetup {
    const found = this.#require(id);
    if (name !== undefined) this.#refuseTaken(name, id);
    // Onto what is stored now, so a pick another client made meanwhile stays.
    const picks = connections
      ? definedOnly(connections)
      : ({} as Partial<IdentityConnections>);
    if (connections)
      this.#checkConnections({
        claude: found.claude,
        codex: found.codex,
        gemini: found.gemini,
        copilot: found.copilot,
        ...picks,
      } as IdentityConnections);
    const fields = {
      ...(name === undefined ? {} : { name }),
      ...gitFields(found.copilot, git),
      ...picks,
      ...(browserProfile === undefined ? {} : { browserProfile }),
      ...limitFields(limits),
    };
    if (Object.keys(fields).length > 0)
      this.#db
        .update(identities)
        .set(fields)
        .where(eq(identities.id, id))
        .run();
    return this.setup();
  }

  setDefault(id: string): IdentitySetup {
    this.#require(id);
    this.#setDefault(id);
    return this.setup();
  }

  /**
   * Deletes identity `id`. Refuses the default and one a run is working,
   * waiting or queued under. The caller moves its projects to the default.
   */
  remove(id: string): IdentitySetup {
    const found = this.#require(id);
    if (this.setup().defaultId === id)
      throw new RpcError(
        'bad_request',
        `${found.name} is the default identity. Make another one the default first.`,
      );
    const busy = this.#db
      .select({ id: agentRuns.id })
      .from(agentRuns)
      .where(
        and(
          or(eq(agentRuns.identityId, id), eq(agentRuns.chosenIdentityId, id)),
          inArray(agentRuns.status, ['queued', 'running', 'waiting']),
        ),
      )
      .all().length;
    if (busy > 0)
      throw new RpcError(
        'bad_request',
        `${busy === 1 ? 'A run is' : `${busy} runs are`} working as ${found.name}. Delete it once ${busy === 1 ? 'it ends' : 'they end'}.`,
      );
    if (
      this.#db
        .select({ id: runSchedules.id })
        .from(runSchedules)
        .where(eq(runSchedules.identityId, id))
        .get()
    )
      throw new RpcError(
        'bad_request',
        `A schedule works as ${found.name}. Change its Works as choice or delete the schedule first.`,
      );
    this.#db.delete(identities).where(eq(identities.id, id)).run();
    return this.setup();
  }

  /** The identities that pick connection `id`, by name. */
  usingConnection(id: string): string[] {
    return this.setup()
      .identities.filter((identity) =>
        Object.values<string>(identity.connections).includes(id),
      )
      .map((identity) => identity.name);
  }

  #rows(): Row[] {
    return this.#db
      .select()
      .from(identities)
      .orderBy(identities.createdAt, identities.id)
      .all();
  }

  #find(id: string): Row | undefined {
    return this.#db
      .select()
      .from(identities)
      .where(eq(identities.id, id))
      .get();
  }

  #require(id: string): Row {
    const row = this.#find(id);
    if (!row) throw new RpcError('bad_request', 'That identity was deleted');
    return row;
  }

  #insert(name: string, connections?: IdentityConnections): Row {
    const row: Row = {
      id: randomUUID(),
      name,
      ...(connections ?? OWN_CONNECTIONS),
      copilot: connections?.copilot ?? 'auto',
      gitName: null,
      gitEmail: null,
      github: null,
      sshKey: null,
      browserProfile: null,
      limitPolicy: 'wait',
      limitOrder: null,
      createdAt: this.#now().toISOString(),
    };
    this.#db.insert(identities).values(row).run();
    return row;
  }

  #setDefault(id: string): void {
    this.#db
      .insert(workspaceMeta)
      .values({ key: DEFAULT_KEY, value: id })
      .onConflictDoUpdate({ target: workspaceMeta.key, set: { value: id } })
      .run();
  }

  /** Two identities with one name could not be told apart in a picker. */
  #refuseTaken(name: string, except?: string): void {
    const taken = this.#rows().some(
      (row) =>
        row.id !== except && row.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken)
      throw new RpcError(
        'bad_request',
        `There is already an identity called ${name}`,
      );
  }

  /** Refuses an added connection that was removed. */
  #checkConnections(connections: IdentityConnections): void {
    for (const harness of IdentityHarness.options) {
      const id = connections[harness];
      if (isAddedConnection(id) && !this.#connections.find(id))
        throw new RpcError(
          'bad_request',
          'That connection was removed. Pick another one.',
        );
    }
  }
}

/** The columns a change to an identity's limits sets. */
function limitFields(limits: IdentityLimitsPatch | undefined) {
  return {
    ...(limits?.policy === undefined ? {} : { limitPolicy: limits.policy }),
    ...(limits?.order === undefined
      ? {}
      : { limitOrder: JSON.stringify(completeLimitOrder(limits.order)) }),
  };
}

function definedOnly(
  patch: IdentityConnectionsPatch,
): Partial<IdentityConnections> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  );
}

function toIdentity(row: Row): Identity {
  // Only this store writes these columns, each checked as a connection of
  // its tool on the way in.
  return {
    id: row.id,
    name: row.name,
    connections: {
      claude: row.claude,
      codex: row.codex,
      gemini: row.gemini,
      copilot: row.copilot === 'auto' ? 'copilot' : row.copilot,
    },
    git: {
      name: row.gitName,
      email: row.gitEmail,
      github: row.github,
      sshKey: row.sshKey,
    },
    browserProfile: row.browserProfile,
    limits: {
      policy: LimitPolicy.safeParse(row.limitPolicy).data ?? 'wait',
      order: storedOrder(row.limitOrder),
    },
  } as Identity;
}

/** The order kept in `limit_order`, every tool once; the default if unreadable. */
function storedOrder(stored: string | null): LimitOrder {
  if (stored === null) return [...DEFAULT_LIMIT_ORDER];
  try {
    const parsed = LimitOrder.safeParse(JSON.parse(stored));
    return parsed.success
      ? completeLimitOrder(parsed.data)
      : [...DEFAULT_LIMIT_ORDER];
  } catch {
    return [...DEFAULT_LIMIT_ORDER];
  }
}

/** The projects `projectIdentity` looks in. */
interface ProjectList {
  list(): readonly { id: string; identityId: string | null }[];
}

/**
 * Who project `projectId` works as: its identity, or the default one outside
 * a project or when the project names none.
 */
export function projectIdentity(
  identities: Pick<IdentityStore, 'resolve'>,
  projects: ProjectList,
  projectId: string | null,
): Identity {
  const project =
    projectId === null
      ? undefined
      : projects.list().find((p) => p.id === projectId);
  return identities.resolve(project?.identityId ?? null);
}

function gitFields(copilot: string, git: GitPatch | undefined) {
  return {
    // Once chosen, clearing GitHub must stop runs, never switch accounts.
    ...(copilot === 'auto' && git?.github ? { copilot: 'github' } : {}),
    ...(git?.name === undefined ? {} : { gitName: git.name }),
    ...(git?.email === undefined ? {} : { gitEmail: git.email }),
    ...(git?.sshKey === undefined ? {} : { sshKey: git.sshKey }),
    ...(git?.github === undefined ? {} : { github: git.github }),
  };
}
