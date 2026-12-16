import type { SuggestedSetup } from '@ariadne/contracts';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Lock files and the command that installs what they pin, most specific
 * first: the first file a folder has decides. Only commands that read the
 * lock file as it is, so a setup never changes what the repository pins.
 */
const LOCK_FILES: readonly SuggestedSetup[] = [
  { file: 'pnpm-lock.yaml', command: 'pnpm install --frozen-lockfile' },
  { file: 'yarn.lock', command: 'yarn install --frozen-lockfile' },
  { file: 'package-lock.json', command: 'npm ci' },
  { file: 'bun.lock', command: 'bun install --frozen-lockfile' },
  { file: 'bun.lockb', command: 'bun install --frozen-lockfile' },
  { file: 'uv.lock', command: 'uv sync --frozen' },
  { file: 'poetry.lock', command: 'poetry install' },
  { file: 'Pipfile.lock', command: 'pipenv sync' },
  { file: 'Gemfile.lock', command: 'bundle install' },
  { file: 'composer.lock', command: 'composer install' },
  { file: 'go.sum', command: 'go mod download' },
  { file: 'Cargo.lock', command: 'cargo fetch --locked' },
];

/**
 * The setup command a folder's lock file suggests, or null when it has
 * none. The user decides whether to use it: nothing runs from a suggestion
 * alone.
 */
export async function suggestSetup(
  folder: string,
): Promise<SuggestedSetup | null> {
  for (const candidate of LOCK_FILES) {
    const found = await stat(join(folder, candidate.file)).then(
      (info) => info.isFile(),
      () => false,
    );
    if (found) return candidate;
  }
  return null;
}
