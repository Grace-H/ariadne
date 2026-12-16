import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { suggestSetup } from './suggest.ts';

describe('suggestSetup', () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'suggest-'));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('suggests nothing without a lock file', async () => {
    await writeFile(join(folder, 'package.json'), '{}');
    expect(await suggestSetup(folder)).toBeNull();
  });

  it.each([
    ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile'],
    ['package-lock.json', 'npm ci'],
    ['yarn.lock', 'yarn install --frozen-lockfile'],
    ['uv.lock', 'uv sync --frozen'],
    ['Cargo.lock', 'cargo fetch --locked'],
    ['go.sum', 'go mod download'],
  ])('reads %s', async (file, command) => {
    await writeFile(join(folder, file), '');
    expect(await suggestSetup(folder)).toEqual({ file, command });
  });

  it('takes the first lock file in its order when there are two', async () => {
    await writeFile(join(folder, 'package-lock.json'), '');
    await writeFile(join(folder, 'pnpm-lock.yaml'), '');
    expect(await suggestSetup(folder)).toMatchObject({
      file: 'pnpm-lock.yaml',
    });
  });

  it('suggests nothing for a folder that is not there', async () => {
    expect(await suggestSetup(join(folder, 'gone'))).toBeNull();
  });
});
