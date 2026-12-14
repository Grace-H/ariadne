import { z } from 'zod';
import type { RunHarness } from './connection-ids.ts';

/*
 * Runs in the cloud: which agents can work there, whether a project lets
 * them, and whether a folder can send a run there.
 */

/**
 * Where a run's agent works: on this computer, or in a cloud session that
 * keeps going with the computer off (Claude Code or Codex, for a folder whose
 * repository is on GitHub).
 */
export const RunWhere = z.enum(['computer', 'cloud']);
export type RunWhere = z.infer<typeof RunWhere>;

/** The agents whose runs can work in the cloud: on claude.ai, on Codex Cloud. */
export type CloudHarness = Extract<RunHarness, 'claude' | 'codex'>;

/** Whether runs of `harness` can work in the cloud. */
export function hasCloud(harness: RunHarness): harness is CloudHarness {
  return harness === 'claude' || harness === 'codex';
}

/**
 * Whether the project lets runs of `harness` go to the cloud: each agent's
 * company (Anthropic, OpenAI) is agreed to on its own.
 */
export function cloudAllowed(
  project: { cloudRuns: boolean; codexCloudRuns: boolean },
  harness: CloudHarness,
): boolean {
  return harness === 'codex' ? project.codexCloudRuns : project.cloudRuns;
}

/**
 * Whether a folder can send a run to the cloud, and what the cloud will
 * start from:
 * - `ready`: its repository is on GitHub. `branch` is the branch checked
 *   out (null when HEAD is detached); `unpushed` counts its commits that are
 *   not on GitHub as far as Git last heard, and is null when the branch was
 *   never pushed. The cloud clones GitHub's copy, so those are left out.
 * - `unavailable`: it can't, and `reason` says why in words for the user.
 */
export const CloudReadiness = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('ready'),
    repository: z.string(),
    branch: z.string().nullable(),
    unpushed: z.number().int().nonnegative().nullable(),
  }),
  z.object({ state: z.literal('unavailable'), reason: z.string() }),
]);
export type CloudReadiness = z.infer<typeof CloudReadiness>;

/**
 * The project's own words a cloud run can be told besides its prompt: its
 * Instructions page, the user's Memory page (unless the project turned it
 * off) and the project's Memory page. Each is approved on its own.
 */
export const CloudSource = z.enum([
  'instructions',
  'personalMemory',
  'projectMemory',
]);
export type CloudSource = z.infer<typeof CloudSource>;

/**
 * The version of what an approval covers. A consent saved at another
 * version (or before there were versions) approves no source, so the
 * project asks again before any is sent.
 */
export const CLOUD_CONTEXT_VERSION = 1;

/** One source a cloud run of this project would send, with a preview. */
export const CloudContextSource = z.object({
  source: CloudSource,
  /** What the source is called in the app. */
  label: z.string(),
  /** The length of the text that would be sent, in characters. */
  chars: z.number().int().nonnegative(),
  /** The start of that text. */
  preview: z.string(),
});
export type CloudContextSource = z.infer<typeof CloudContextSource>;

/**
 * What a project's cloud runs of one agent would send besides the prompt
 * (`available`), and which of it the user approved (`approved`; null when
 * not asked yet at this version).
 */
export const CloudContext = z.object({
  available: z.array(CloudContextSource),
  approved: z.array(CloudSource).nullable(),
});
export type CloudContext = z.infer<typeof CloudContext>;
