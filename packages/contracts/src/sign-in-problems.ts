/*
 * Problems with how a tool signed in, which stop every reply and run
 * until the user fixes them. The host words them and
 * stores the words on the answer or run; the app reads the kind back from
 * those words, to offer the one action that fixes it and to hold Retry
 * back until the connection works again.
 */

/**
 * - `signIn`: nobody is signed in.
 * - `account`: the account signed in can't use Claude Code (Claude only).
 * - `apiKey`: the tool would use an API key, which Ariadne never does.
 * - `setup`: the tool would use another provider or billing method.
 * - `plan`: the plan does not cover what was asked (Claude only).
 *
 * `setup` does not hold Retry back: nothing says when it is fixed, so Retry
 * stays and a second refusal shows the line again.
 */
export type SignInProblemKind =
  'signIn' | 'account' | 'apiKey' | 'setup' | 'plan';

/** Where Settings keeps the Sign in and Sign out buttons, as the app names it. */
const SETTINGS = 'Settings › Assistant and subscriptions';

/**
 * What the user is told about each problem, besides an API key's. The app
 * reads the kind back from these words: when you change one, add the old
 * words to `EARLIER_TEXT`, so answers stored before still show their fix.
 */
export const CLAUDE_PROBLEM_TEXT = {
  signIn: `Claude Code is not signed in. Sign in under ${SETTINGS}, then try again.`,
  account: `This Claude account cannot use Claude Code. Sign out under ${SETTINGS} and sign in with another account, then try again.`,
  plan: 'Your Claude plan does not cover this. Check your plan on claude.ai, then try again.',
} as const satisfies Partial<Record<SignInProblemKind, string>>;

const API_KEY_START = 'Claude Code would sign in with an API key';

/** What the user is told when Claude Code would use a key from `source`. */
export function claudeApiKeyText(source: string): string {
  return `${API_KEY_START} (${source}), not your Claude subscription. Remove the key from Claude Code's settings, sign in under ${SETTINGS}, then try again.`;
}

/** Words earlier builds stored, which still show on older answers. */
const EARLIER_TEXT: Record<string, SignInProblemKind> = {
  'Claude Code is not signed in. Run `claude auth login` in a terminal, then reply to try again.':
    'signIn',
  'This Claude account cannot use Claude Code. Sign in with another one (`claude auth login`), then reply to try again.':
    'account',
  'Your Claude plan does not cover this. Check your subscription, then reply to try again.':
    'plan',
};

// The tools share their longer instructions with runs and Settings. Keep
// recognising those on older answers, but store only the fix for chat.
// Order matters: the specific `apiKey` starts come before the broad
// `Codex would sign in with ` start of `setup`, and the first match wins.
const TOOL_PROBLEMS = [
  { name: 'Codex', kind: 'signIn', starts: ['Codex is not signed in:'] },
  {
    name: 'Gemini CLI',
    kind: 'signIn',
    starts: [
      'Gemini CLI is not signed in:',
      'Gemini CLI has no saved Google login:',
    ],
  },
  {
    name: 'Copilot CLI',
    kind: 'signIn',
    starts: ['Copilot CLI is not signed in:'],
  },
  {
    name: 'Codex',
    kind: 'apiKey',
    starts: ['Codex would sign in with an API key,'],
  },
  {
    name: 'Gemini CLI',
    kind: 'apiKey',
    starts: ['Gemini CLI is set up to use an API key,'],
  },
  {
    name: 'Codex',
    kind: 'setup',
    starts: [
      'Codex is set up to use another model provider,',
      'Codex would sign in with ',
    ],
  },
  {
    name: 'Gemini CLI',
    kind: 'setup',
    starts: ['Gemini CLI is set up to sign in with '],
  },
  {
    name: 'Copilot CLI',
    kind: 'setup',
    starts: ['Copilot CLI is set up with models you bring yourself ('],
  },
] as const;

function toolProblem(error: string) {
  return TOOL_PROBLEMS.find(({ starts }) =>
    starts.some((start) => error.startsWith(start)),
  );
}

function words({ name, kind }: (typeof TOOL_PROBLEMS)[number]): string {
  if (kind === 'signIn')
    return `${name} is not signed in. Sign in under ${SETTINGS}, then try again.`;
  const reason =
    kind === 'apiKey'
      ? 'is set up with an API key'
      : 'is not using your subscription';
  return `${name} ${reason}. Check its setup under ${SETTINGS}, then try again.`;
}

/** Keep terminal instructions in Settings, out of the stored answer. */
export function answerErrorText(error: string): string {
  const problem = toolProblem(error);
  return problem ? words(problem) : error;
}

const KINDS = new Map<string, SignInProblemKind>([
  ...Object.entries(EARLIER_TEXT),
  ...TOOL_PROBLEMS.map((problem) => [words(problem), problem.kind] as const),
  ...Object.entries(CLAUDE_PROBLEM_TEXT).map(
    ([kind, text]) => [text, kind as SignInProblemKind] as const,
  ),
]);

/** The sign-in problem an error stored on an answer names, if it is one. */
export function signInProblemOf(
  error: string | null | undefined,
): SignInProblemKind | undefined {
  if (!error) return undefined;
  if (error.startsWith(API_KEY_START)) return 'apiKey';
  return KINDS.get(error) ?? toolProblem(error)?.kind;
}

/**
 * Whether asking again can only work once the connection's check says it is
 * fixed. A check can't tell an account that may use Claude Code, or a plan
 * that covers a question, so Retry stays for those.
 */
export function blocksRetry(kind: SignInProblemKind | undefined): boolean {
  return kind === 'signIn' || kind === 'apiKey';
}
