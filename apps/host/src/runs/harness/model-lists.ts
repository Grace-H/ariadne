import {
  CLAUDE_MODELS,
  githubCopilot,
  type RunHarness,
  type RunModel,
} from '@ariadne/contracts';
import {
  connectionEnv,
  type ConnectionFinder,
  type Env,
} from '../../ai/sign-in-folder.ts';
import { RunError } from '../run-error.ts';
import type { Harness } from './harness.ts';

/**
 * What a harness offers while it can't list its own models: Claude's
 * current family, so its pickers are never empty.
 */
const FALLBACKS: Partial<Record<RunHarness, readonly RunModel[]>> = {
  claude: CLAUDE_MODELS,
};

/** How long an empty model list is kept before the harness is asked again. */
const EMPTY_MODELS_MS = 60_000;

/**
 * How long a caller waits for a harness's list: well inside the desktop's
 * 10 s call timeout, since a tool's first start after a launch can take
 * longer on Windows (the program is scanned as it starts). A list that
 * comes later is still kept for the next ask.
 */
const ANSWER_WITHIN_MS = 6_000;

/** A harness's models, and whether the tool itself listed them. */
export interface ModelAnswer {
  models: RunModel[];
  /**
   * True when the tool could not list them (not installed, not signed in,
   * or the sign-in's folder is gone): the models shown are a stand-in or
   * none, not what that sign-in offers.
   */
  unverified: boolean;
}

/** One sign-in's models: the tool's own, or an added connection's. */
export interface ModelsOf {
  harness: RunHarness;
  /** An added connection's id; the tool's own sign-in when left out. */
  connection?: string | undefined;
  /**
   * What the added connection sets over the tool's environment; undefined
   * once it is removed, which nothing may fall back from.
   */
  env?: Env | undefined;
}

/**
 * The models each sign-in offers, its default first, kept apart per
 * connection so one account's list is never shown for another. Windows
 * asking at once share one answer, and a list is kept, so the picker does
 * not start Codex each time; an empty one only for a minute, until it is
 * installed or signed in. A harness with a fallback (Claude's current
 * family) offers it while its own list is empty, marked unverified, and is
 * asked again a minute later too. A tool slower than `ANSWER_WITHIN_MS`
 * gets the same stand-in, marked unverified, until its own list comes.
 */
export class ModelLists {
  readonly #harnesses: Record<RunHarness, Harness>;
  /** Each sign-in's models: a list on its way, or kept once it came. */
  readonly #lists = new Map<string, Promise<ModelAnswer>>();

  readonly #connections: ConnectionFinder;
  readonly #answerWithinMs: number;

  constructor(
    harnesses: Record<RunHarness, Harness>,
    connections: ConnectionFinder,
    { answerWithinMs = ANSWER_WITHIN_MS }: { answerWithinMs?: number } = {},
  ) {
    this.#harnesses = harnesses;
    this.#connections = connections;
    this.#answerWithinMs = answerWithinMs;
  }

  /**
   * The models `harness` offers on a sign-in, its default first: the tool's
   * own, or the added `connection`'s, which must belong to `harness`.
   */
  on(harness: RunHarness, connection?: string): Promise<ModelAnswer> {
    if (connection === undefined) return this.of({ harness });
    const owner = githubCopilot(connection)
      ? 'copilot'
      : this.#connections.find(connection)?.harness;
    if (owner && owner !== harness) {
      return Promise.reject(
        new RunError(`${connection} is not a ${harness} connection`),
      );
    }
    return this.of({
      harness,
      connection,
      env: connectionEnv(this.#connections, connection),
    });
  }

  of({ harness, connection, env }: ModelsOf): Promise<ModelAnswer> {
    // A removed connection has no sign-in to ask: nothing is shown for it.
    if (connection !== undefined && env === undefined) {
      return Promise.resolve({ models: [], unverified: true });
    }
    const key = keyOf(harness, connection);
    const fallback = () => [...(FALLBACKS[harness] ?? [])];
    const list =
      this.#lists.get(key) ?? this.#ask(harness, connection, env, fallback);
    // A slow tool answers with the stand-in, marked unverified, while its
    // own list keeps coming for the next ask.
    return this.#inTime(list, {
      models: connection === undefined ? fallback() : [],
      unverified: true,
    });
  }

  #ask(
    harness: RunHarness,
    connection: string | undefined,
    env: Env | undefined,
    fallback: () => RunModel[],
  ): Promise<ModelAnswer> {
    const key = keyOf(harness, connection);
    const asked: Promise<ModelAnswer> = this.#harnesses[harness]
      .models(env)
      .then(
        (models) => {
          if (models.length > 0) return { models, unverified: false };
          this.#forgetLater(key, asked);
          return {
            models: connection === undefined ? fallback() : [],
            unverified: connection !== undefined || harness in FALLBACKS,
          };
        },
        (error: unknown) => {
          if (!FALLBACKS[harness] && connection === undefined) {
            this.#forget(key, asked);
            throw error;
          }
          this.#forgetLater(key, asked);
          return {
            models: connection === undefined ? fallback() : [],
            unverified: true,
          };
        },
      );
    this.#lists.set(key, asked);
    return asked;
  }

  /** `list`, or `late` once `answerWithinMs` passed without it. */
  #inTime(list: Promise<ModelAnswer>, late: ModelAnswer): Promise<ModelAnswer> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<ModelAnswer>((resolve) => {
      timer = setTimeout(() => resolve(late), this.#answerWithinMs);
      timer.unref();
    });
    return Promise.race([list, deadline]).finally(() => clearTimeout(timer));
  }

  /**
   * Asks again at the next `of`: the sign-in of `harness`'s own connection,
   * or of the added `connection`, changed, so its models may have too.
   */
  forget(harness: RunHarness, connection?: string): void {
    this.#lists.delete(keyOf(harness, connection));
  }

  #forgetLater(key: string, list: Promise<ModelAnswer>): void {
    setTimeout(() => this.#forget(key, list), EMPTY_MODELS_MS).unref();
  }

  #forget(key: string, list: Promise<ModelAnswer>): void {
    if (this.#lists.get(key) === list) this.#lists.delete(key);
  }
}

function keyOf(harness: RunHarness, connection: string | undefined): string {
  return connection === undefined ? harness : `${harness}:${connection}`;
}
