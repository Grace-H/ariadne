import type { Project, ProjectRepositoryBrings } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import {
  checkConnectionsUnlessRecent,
  onConnectionChecks,
  statusOf,
} from '../connection-checks.ts';
import { nameOf } from '../connection-names.ts';
import {
  connectionIn,
  hasIdentities,
  identityOf,
  onIdentities,
} from '../identities/identity-setup.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { RepositoryStateFollower } from '../repository-state/follow-states.ts';
import { agentProblems, readyNotes } from './ready-agents.ts';

/** What the readiness reads and writes through. */
export interface ReadinessOptions {
  api: Pick<AriadneBridge, 'call'>;
  /** Each project's repositories as on disk, and their setup commands. */
  repositoryStates: Pick<
    RepositoryStateFollower,
    'get' | 'load' | 'onChange' | 'setSetup' | 'runSetup'
  >;
  /** The strip: the project it shows, whether it shows, and how it draws. */
  around: {
    current(): string | undefined;
    shown(): boolean;
    draw(): void;
  };
  onError(error: unknown): void;
}

/**
 * What **Ready to work** knows beyond the folders (#1083): the accounts
 * checked, the repositories' setup and what they bring. It loads them for
 * the shown project, follows the window's checks while the strip shows, and
 * runs the buttons of the setup lines.
 */
export function createReadiness({
  api,
  repositoryStates,
  around: { current, shown, draw },
  onError,
}: ReadinessOptions) {
  let brings: ProjectRepositoryBrings | undefined;
  const loads = latestAnswer(shown);
  /** Repositories whose setup command runs now, from **Retry**. */
  const busy = new Set<string>();
  let stops: (() => void)[] = [];

  return {
    /** Loads the project's repositories and what they bring. */
    load(id: string): void {
      // A failed look leaves those lines out; the folders still show.
      repositoryStates.load(id).catch(() => undefined);
      const asked = loads.ask();
      api.call('repositories.brings', { projectId: id }).then(
        (answer) => {
          if (asked.stale() || current() !== id) return;
          brings = answer;
          draw();
        },
        () => undefined,
      );
    },
    /** Draws on each change the window hears of, until `unfollow`. */
    follow(): void {
      if (stops.length > 0) return;
      stops = [
        repositoryStates.onChange((state) => {
          if (state.projectId === current()) draw();
        }),
        onConnectionChecks(draw),
        onIdentities(draw),
      ];
      checkConnectionsUnlessRecent(api).catch(() => undefined);
    },
    unfollow(): void {
      loads.drop();
      for (const stop of stops) stop();
      stops = [];
    },
    /** What the strip draws of it for `project`. */
    state(project: Project) {
      const facts = {
        project,
        states: repositoryStates.get(project.id),
        brings: brings?.projectId === project.id ? brings : undefined,
        statusOf,
        connectionIn: (harness: Parameters<typeof connectionIn>[1]) =>
          connectionIn(project, harness),
        nameOf,
        identity: identityOf(project),
        manyIdentities: hasIdentities(),
      };
      return {
        agentProblems: agentProblems(facts),
        notes: readyNotes(facts),
        setupBusy: [...busy],
      };
    },
    /** The buttons of the setup lines: keep the suggested command, run it again. */
    actions: {
      useSetup(project: Project, root: string, command: string): void {
        repositoryStates.setSetup(project.id, root, { command }).catch(onError);
      },
      retrySetup(project: Project, root: string): void {
        busy.add(root);
        draw();
        repositoryStates
          .runSetup(project.id, root)
          .catch(onError)
          .finally(() => {
            busy.delete(root);
            // How it ended is kept by the host: read it, and what it fixed.
            repositoryStates.load(project.id).catch(() => undefined);
            draw();
          });
      },
    },
  };
}
