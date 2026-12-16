import type { AgentRun, ConnectionId, RunHarness } from '@ariadne/contracts';
import type { IdentityStore } from '../../identities/store.ts';
import type { ProjectStore } from '../../projects.ts';
import { continueOn } from './continue-on.ts';
import { LimitWaits, type LimitWaitsOptions } from './limit-waits.ts';
import { queuedOut } from './queued-out.ts';

export interface RunLimitsOptions extends LimitWaitsOptions {
  projects: ProjectStore;
  identities: IdentityStore;
  /** A tool's name: "Codex". */
  harnessName: (harness: RunHarness) => string;
  /** Whether the run's agent is working or being set up. */
  working: (id: string) => boolean;
  /** Refuses to go on with a run that is settled or being settled. */
  refuse: (id: string) => void;
}

/**
 * What runs do about their plans' limits (#991): wait and resume
 * (`LimitWaits`), hold queued runs while their plan is out, and continue
 * on another tool or account.
 */
export class RunLimits extends LimitWaits {
  readonly #options: RunLimitsOptions;

  constructor(options: RunLimitsOptions) {
    super(options);
    this.#options = options;
  }

  /** Continues run `id` on `to`, with the user's `text` if any (#1053). */
  continueOn(id: string, to: ConnectionId, text?: string): Promise<AgentRun> {
    const { refuse, records, identities, harnessName, working, send } =
      this.#options;
    refuse(id);
    return continueOn(
      {
        records,
        identities: () => identities.setup(),
        toolName: harnessName,
        working,
        send,
      },
      id,
      to,
      text,
    );
  }

  /** Whether a queued run's plan is out now, so the queue holds it. */
  queuedOut(id: string): boolean {
    const { records, projects, identities, out } = this.#options;
    const waitsOn = (connection: string) => this.waitsOn(connection);
    return queuedOut(
      { records, projects, identities, out: out(), waitsOn },
      id,
    );
  }
}
