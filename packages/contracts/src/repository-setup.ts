import { z } from 'zod';

/*
 * Setting up a repository's copies (epic #896, #1081): a command that
 * installs what the code needs (`pnpm install`), run after a clone and in
 * each new copy of a queued run before its agent starts, and ignored files
 * (`.env`) copied into those copies.
 */

/** Longest setup command the app takes. */
export const MAX_SETUP_COMMAND_CHARS = 1_000;

/** Most files **Copy into run copies** lists for one repository. */
export const MAX_COPY_FILES = 20;

/** Largest file that is copied into a run's copy: bigger ones are left out. */
export const MAX_COPY_FILE_BYTES = 1_000_000;

/** Most of a setup command's output the host keeps and shows (the end of it). */
export const MAX_SETUP_OUTPUT_CHARS = 20_000;

/** Longest a setup command may run before it is stopped, in minutes. */
export const SETUP_TIMEOUT_MINUTES = 10;

/**
 * Why `path` can't be copied into a run's copy, or null when it can: it must
 * name a file inside the repository (relative, no `..`, not inside `.git`).
 */
export function copyPathProblem(path: string): string | null {
  if (path.trim() === '') return 'Type a file’s path.';
  if (path.length > 200) return 'That path is too long.';
  // eslint-disable-next-line no-control-regex -- control characters are refused in paths
  if (/[\x00-\x1f]/.test(path)) return 'That path holds a control character.';
  if (/^([/\\]|[A-Za-z]:)/.test(path))
    return 'Use a path from the repository’s top folder, such as .env.';
  const parts = path.split(/[/\\]+/).filter((part) => part !== '');
  if (parts.some((part) => part === '..' || part === '.'))
    return 'The path can’t go up with .. or use . parts.';
  if (parts[0]?.toLowerCase() === '.git')
    return 'Files inside .git can’t be copied.';
  if (/[/\\]$/.test(path)) return 'Name a file, not a folder.';
  return null;
}

export const CopyPath = z
  .string()
  .max(200)
  .refine((path) => copyPathProblem(path) === null, {
    error: 'Not a file path inside the repository',
  });

export const SetupCommand = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SETUP_COMMAND_CHARS);

/** A command suggested from a lock file the repository has. */
export const SuggestedSetup = z.object({
  command: z.string().max(MAX_SETUP_COMMAND_CHARS),
  /** The file it was suggested from (`pnpm-lock.yaml`). */
  file: z.string().max(100),
});
export type SuggestedSetup = z.infer<typeof SuggestedSetup>;

/**
 * How the setup command last ended in a repository, whichever way it ran:
 * after a clone, from **Run setup**, or in a run's copy. `command` is the
 * one that ran, so a result of a command since replaced is not mistaken
 * for the new one's.
 */
export const LastSetup = z.object({
  command: z.string().max(MAX_SETUP_COMMAND_CHARS),
  ok: z.boolean(),
  /** The end of what it printed. */
  output: z.string().max(MAX_SETUP_OUTPUT_CHARS + 200),
  at: z.iso.datetime(),
});
export type LastSetup = z.infer<typeof LastSetup>;

/** How a repository is set up in a project, and what could be. */
export const RepositorySetup = z.object({
  /** The command the user chose; null for none. */
  command: z.string().max(MAX_SETUP_COMMAND_CHARS).nullable(),
  /** What the repository's lock file suggests, if it has one. */
  suggested: SuggestedSetup.nullable(),
  /** Files copied into each run's copy, relative to the repository's top folder. */
  copy: z.array(CopyPath).max(MAX_COPY_FILES),
  /**
   * Ignored files in the repository's top folder that could be copied
   * (`.env`, `.env.local`), not already in `copy`.
   */
  candidates: z.array(CopyPath).max(MAX_COPY_FILES),
  /** How the command last ended; null or left out when it never ran. */
  last: LastSetup.nullable().optional(),
});
export type RepositorySetup = z.infer<typeof RepositorySetup>;

/** What a setup command did. */
export const SetupResult = z.object({
  command: z.string().max(MAX_SETUP_COMMAND_CHARS),
  ok: z.boolean(),
  /** The end of what it printed. */
  output: z.string().max(MAX_SETUP_OUTPUT_CHARS + 200),
});
export type SetupResult = z.infer<typeof SetupResult>;

/** What a repository's copies say about their files. */
export const NO_SETUP: RepositorySetup = {
  command: null,
  suggested: null,
  copy: [],
  candidates: [],
};
