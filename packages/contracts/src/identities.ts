import { z } from 'zod';
import {
  connectionHarness,
  ConnectionId,
  githubCopilot,
  FolderHarness,
  RunHarness,
} from './connection-ids.ts';
import { BrowserProfileId } from './browser-profile.ts';
import { SignInProgress } from './sign-in.ts';
import { NoParams } from './no-params.ts';

/**
 * Identities: who Ariadne works as in a project, such as "Personal" or
 * "Work". Each names one connection per tool, so a project's runs and
 * assistant replies sign in as that identity's accounts. One identity is
 * the default: projects that pick none, and everything outside a project
 * (Mail, the daily note), work as it. Ariadne makes "Personal" from each
 * tool's own connection on first start, so nothing changes until the user
 * adds another.
 */

export const IdentityHarness = FolderHarness;
export type IdentityHarness = z.infer<typeof IdentityHarness>;

export const IdentityId = z.uuid();
export type IdentityId = z.infer<typeof IdentityId>;

/** Longest name an identity can have, in characters. */
export const MAX_IDENTITY_NAME_CHARS = 60;

/** Most identities the user can have. */
export const MAX_IDENTITIES = 20;

/** What the identity Ariadne makes first is called. */
export const FIRST_IDENTITY_NAME = 'Personal';

/** A name the user typed, on one line. */
export const IdentityName = z
  .string()
  .max(1000)
  .transform((name) => name.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1, 'Give it a name').max(MAX_IDENTITY_NAME_CHARS));

/**
 * The connection an identity uses for each tool that can have more than
 * one; each must be a connection of that tool. Every identity uses the default
 * Antigravity connection.
 */
const CopilotPick = z.union([ConnectionId, z.literal('github')]);

export const IdentityConnections = z
  .object({
    claude: ConnectionId,
    codex: ConnectionId,
    gemini: ConnectionId,
    copilot: CopilotPick.default('copilot'),
  })
  .refine(
    (connections) =>
      IdentityHarness.options.every((harness) =>
        matchesTool(harness, connections[harness]),
      ),
    'Each tool needs one of its own connections',
  );
function matchesTool(harness: IdentityHarness, id: ConnectionId | 'github') {
  return id === 'github'
    ? harness === 'copilot'
    : !githubCopilot(id) && connectionHarness(id) === harness;
}
export type IdentityConnections = z.infer<typeof IdentityConnections>;

/**
 * Some of an identity's connections to change; the others stay as the host
 * has them, so two picks made before the first answer both persist.
 */
export const IdentityConnectionsPatch = z
  .object({
    claude: ConnectionId.optional(),
    codex: ConnectionId.optional(),
    gemini: ConnectionId.optional(),
    copilot: CopilotPick.optional(),
  })
  .refine(
    (patch) =>
      IdentityHarness.options.every(
        (harness) =>
          patch[harness] === undefined || matchesTool(harness, patch[harness]),
      ),
    'Each tool needs one of its own connections',
  );
export type IdentityConnectionsPatch = z.infer<typeof IdentityConnectionsPatch>;

/** Each tool's own connection: what "Personal" starts with. */
export const OWN_CONNECTIONS: IdentityConnections = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  copilot: 'copilot',
};

/**
 * What a run of an identity does when its plan runs out (#1054):
 * - `wait`: waits for the reset and goes on by itself (the default);
 * - `next`: goes on with the next tool in the identity's order that is
 *   signed in and has room, else waits;
 * - `ask`: waits, and the timeline offers **Continue on…**.
 */
export const LimitPolicy = z.enum(['wait', 'next', 'ask']);
export type LimitPolicy = z.infer<typeof LimitPolicy>;

/** What a new identity does when its plan runs out. */
export const DEFAULT_LIMIT_POLICY: LimitPolicy = 'wait';

/** The tools in the order an identity tries them: each once. */
export const LimitOrder = z
  .array(RunHarness)
  .max(RunHarness.options.length)
  .refine(
    (order) => new Set(order).size === order.length,
    'Each tool can be in the order once',
  );
export type LimitOrder = z.infer<typeof LimitOrder>;

/** The order a new identity starts with: Claude Code first. */
export const DEFAULT_LIMIT_ORDER: readonly RunHarness[] = RunHarness.options;

/**
 * The company whose plan a tool uses. The order only ever moves a run to a
 * tool of another company: a company's own tools share its plan.
 */
export function harnessCompany(harness: RunHarness): string {
  switch (harness) {
    case 'claude':
      return 'anthropic';
    case 'codex':
      return 'openai';
    case 'gemini':
    case 'antigravity':
      return 'google';
    case 'copilot':
      return 'github';
  }
}

/** `order` with the tools it leaves out added at the end, in default order. */
export function completeLimitOrder(order: readonly RunHarness[]): RunHarness[] {
  return [
    ...order,
    ...DEFAULT_LIMIT_ORDER.filter((harness) => !order.includes(harness)),
  ];
}

/** An identity's choice for a plan that runs out, and its tools' order. */
export const IdentityLimits = z.object({
  policy: LimitPolicy,
  /** Every tool, in the order `next` tries them. */
  order: LimitOrder,
});
export type IdentityLimits = z.infer<typeof IdentityLimits>;

/** Wait for the reset, tools in default order: what an identity starts with. */
export const DEFAULT_LIMITS: IdentityLimits = {
  policy: DEFAULT_LIMIT_POLICY,
  order: [...DEFAULT_LIMIT_ORDER],
};

/** What the user changed of an identity's limits; the rest stays. */
export const IdentityLimitsPatch = z.object({
  policy: LimitPolicy.optional(),
  order: LimitOrder.optional(),
});
export type IdentityLimitsPatch = z.infer<typeof IdentityLimitsPatch>;

/** Text on one line, without control characters; empty means none. */
function oneLine(max: number, message: string) {
  return z
    .string()
    .max(max * 4)
    .transform((text) => text.trim())
    .pipe(
      z
        .string()
        .max(max, message)
        // eslint-disable-next-line no-control-regex -- refuses control characters
        .regex(/^[^\x00-\x1f\x7f]*$/, message),
    )
    .transform((text) => text || null);
}

/** Longest Git name or email kept, in characters. */
export const MAX_GIT_FIELD_CHARS = 200;

/** A GitHub account name: letters, digits and single dashes, at most 39. */
export const GITHUB_LOGIN =
  /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/**
 * How an identity works with Git and GitHub, each null to keep what the
 * computer has:
 * - `name` and `email`: the Git author of its runs' commits;
 * - `github`: the GitHub account its runs push and open pull requests as,
 *   signed in with `gh` in a folder of the identity's own;
 * - `sshKey`: the SSH key file its runs push with over SSH.
 * Never a token: GitHub's stays where `gh` keeps it.
 */
export const IdentityGit = z.object({
  name: z.string().min(1).max(MAX_GIT_FIELD_CHARS).nullable(),
  email: z.string().min(1).max(MAX_GIT_FIELD_CHARS).nullable(),
  github: z.string().regex(GITHUB_LOGIN).nullable(),
  sshKey: z.string().min(1).max(4096).nullable(),
});
export type IdentityGit = z.infer<typeof IdentityGit>;

/** Nothing set: the computer's own Git and GitHub, as before identities. */
export const NO_GIT: IdentityGit = {
  name: null,
  email: null,
  github: null,
  sshKey: null,
};

/** What the user typed for an identity's Git and GitHub; empty clears. */
export const IdentityGitInput = z.object({
  name: oneLine(MAX_GIT_FIELD_CHARS, 'Keep the name on one line').optional(),
  email: oneLine(MAX_GIT_FIELD_CHARS, 'Keep the email on one line')
    .refine(
      (email) => email === null || /^[^\s<>@]+@[^\s<>@]+$/.test(email),
      'That is not an email address',
    )
    .optional(),
  github: oneLine(39, 'That is not a GitHub account name')
    .transform((login) => login?.replace(/^@/, '') ?? null)
    .refine(
      (login) => login === null || GITHUB_LOGIN.test(login),
      'That is not a GitHub account name',
    )
    .optional(),
  sshKey: oneLine(4096, 'Keep the path on one line')
    .refine(
      (path) =>
        path === null || /^(?:\/|~[\\/]|[A-Za-z]:[\\/]|\\\\)/.test(path),
      'Give the key file’s full path',
    )
    .optional(),
});
export type IdentityGitInput = z.input<typeof IdentityGitInput>;

export const Identity = z.object({
  id: IdentityId,
  name: z.string().min(1).max(MAX_IDENTITY_NAME_CHARS),
  connections: IdentityConnections,
  git: IdentityGit,
  /**
   * The browser profile its runs' agents open tabs in; null follows
   * Settings › Browser. A profile deleted since means the same.
   */
  browserProfile: BrowserProfileId.nullable(),
  /** What its runs do when their plan runs out. */
  limits: IdentityLimits,
});
export type Identity = z.infer<typeof Identity>;

/**
 * What a deleted identity left behind: its GitHub could not be signed out,
 * so its `gh` folder (and maybe a token in the system keychain) is still
 * there. Cleaning up again needs no identity.
 */
export const IdentityLeftover = z.object({
  /** The deleted identity's id, which names its `gh` folder. */
  id: IdentityId,
  /** What the identity was called. */
  name: z.string(),
  /** The GitHub account still signed in, when known. */
  github: z.string().nullable(),
  /** Why the sign-out failed. */
  reason: z.string().max(2000),
});
export type IdentityLeftover = z.infer<typeof IdentityLeftover>;

/**
 * A GitHub sign-in Ariadne runs for an identity, as a connection's: the
 * page to open, what `gh` printed (its one-time code) and how it ended.
 */
export const GitHubSignIn = SignInProgress.extend({ id: IdentityId });
export type GitHubSignIn = z.infer<typeof GitHubSignIn>;

/**
 * The identity a project could work as, going by a linked folder's GitHub
 * owner: an account or organisation that identity has pushed to before.
 */
export const IdentitySuggestion = z.object({
  identityId: IdentityId,
  /** The GitHub account or organisation the folder's `origin` is under. */
  owner: z.string().regex(GITHUB_LOGIN),
});
export type IdentitySuggestion = z.infer<typeof IdentitySuggestion>;

/** Every identity, oldest first, and which one is the default. */
export const IdentitySetup = z.object({
  identities: z.array(Identity).max(MAX_IDENTITIES),
  defaultId: IdentityId,
});
export type IdentitySetup = z.infer<typeof IdentitySetup>;

/**
 * The connection `identity` runs `harness` on: its pick for a tool that can
 * have several, the tool's own for the others.
 */
export function identityConnection(
  identity: Pick<Identity, 'connections'> &
    Partial<Pick<Identity, 'git' | 'id'>>,
  harness: RunHarness,
): ConnectionId {
  const parsed = IdentityHarness.safeParse(harness);
  const pick = parsed.success ? identity.connections[parsed.data] : harness;
  if (pick !== 'github') return pick;
  return ConnectionId.parse(
    `copilot-github.${identity.id}.${identity.git?.github ?? ''}`,
  );
}

/**
 * The identity a project works as: its own pick, or the default one when it
 * has none or its pick is gone.
 */
export function projectIdentity(
  setup: IdentitySetup,
  identityId: string | null,
): Identity | undefined {
  const find = (id: string | null) =>
    setup.identities.find((identity) => identity.id === id);
  return find(identityId) ?? find(setup.defaultId);
}

export const IdentityMethods = {
  /** Every identity, and which one is the default. */
  'identities.list': { params: NoParams, result: IdentitySetup },
  /** Adds an identity, on each tool's own connection unless given others. */
  'identities.add': {
    params: z.object({
      name: IdentityName,
      connections: IdentityConnections.optional(),
    }),
    result: IdentitySetup,
  },
  /**
   * Renames an identity or changes its connections; only the connections
   * given change. Runs already started keep what they started with; the
   * next one uses the change.
   */
  'identities.update': {
    params: z.object({
      id: IdentityId,
      name: IdentityName.optional(),
      connections: IdentityConnectionsPatch.optional(),
      /** Git and GitHub fields to change; those left out stay. */
      git: IdentityGitInput.optional(),
      /** Where its agents browse; null follows Settings › Browser. */
      browserProfile: BrowserProfileId.nullable().optional(),
      /** What its runs do when their plan runs out; only what is given changes. */
      limits: IdentityLimitsPatch.optional(),
    }),
    result: IdentitySetup,
  },
  /**
   * The identity project `projectId` could work as, going by its linked
   * folders' GitHub owners, or null. Only an identity other than the one
   * the project works as now, and only when one identity alone has pushed
   * to that owner. The app asks; it never switches on its own.
   */
  'identities.suggest': {
    // A project's id (`ProjectId`); projects.ts imports this file.
    params: z.object({ projectId: z.uuid() }),
    result: IdentitySuggestion.nullable(),
  },
  /** Makes an identity the default. */
  'identities.setDefault': {
    params: z.object({ id: IdentityId }),
    result: IdentitySetup,
  },
  /**
   * Deletes an identity. The default can't be deleted, nor one a run is
   * working, waiting or queued under; projects that used it move to the
   * default. When its GitHub could not be signed out, it is gone but
   * `identities.leftovers` lists what is left.
   */
  'identities.remove': {
    params: z.object({ id: IdentityId }),
    result: IdentitySetup,
  },
  /**
   * Starts GitHub's own browser sign-in (`gh auth login --web`) in the
   * identity's own `gh` folder and answers at once; how it goes comes as
   * `identities.gitHubSignIn` events. Once signed in, the account must be
   * the identity's GitHub account (or becomes it, when it names none).
   */
  'identities.gitHubSignIn': {
    params: z.object({ id: IdentityId }),
    result: GitHubSignIn,
  },
  /** Stops a running GitHub sign-in; nothing when none runs. */
  'identities.gitHubSignInStop': {
    params: z.object({ id: IdentityId }),
    result: z.null(),
  },
  /** What deleted identities left signed in to GitHub, oldest first. */
  'identities.leftovers': {
    params: NoParams,
    result: z.array(IdentityLeftover),
  },
  /**
   * Tries again to sign a deleted identity's GitHub out and delete its
   * `gh` folder. Answers what is still left; fails with why when this one
   * still can't be signed out.
   */
  'identities.cleanUpLeftover': {
    params: z.object({ id: IdentityId }),
    result: z.array(IdentityLeftover),
  },
  /** Signs the identity's GitHub account out of its `gh` folder. */
  'identities.gitHubSignOut': {
    params: z.object({ id: IdentityId }),
    result: z.null(),
  },
} as const;

/** Events the host pushes about identities. */
export const IdentityEvents = [
  /** An identity was added, changed or deleted; carries them all. */
  z.object({
    type: z.literal('event'),
    event: z.literal('identities.changed'),
    data: IdentitySetup,
  }),
  /** What deleted identities left signed in changed; carries it all. */
  z.object({
    type: z.literal('event'),
    event: z.literal('identities.leftovers'),
    data: z.array(IdentityLeftover),
  }),
  /** A GitHub sign-in moved on: a page to open, output, its end. */
  z.object({
    type: z.literal('event'),
    event: z.literal('identities.gitHubSignIn'),
    data: GitHubSignIn,
  }),
] as const;
