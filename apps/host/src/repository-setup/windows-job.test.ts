import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jobLauncher } from './windows-job.ts';

describe('jobLauncher', () => {
  let root: string | undefined;
  afterEach(async () => {
    vi.unstubAllEnvs();
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it('answers nothing where there is no Windows PowerShell', () => {
    vi.stubEnv('SystemRoot', join(tmpdir(), 'no-such-windows-ariadne'));
    expect(jobLauncher('make')).toBeNull();
  });

  it('hands the command over in the environment and starts the job script', async () => {
    root = await mkdtemp(join(tmpdir(), 'windows-'));
    const folder = join(root, 'System32', 'WindowsPowerShell', 'v1.0');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'powershell.exe'), '');
    vi.stubEnv('SystemRoot', root);
    const command = 'echo "a & b" && type "C:\\x y\\z"';
    const launcher = jobLauncher(command);
    expect(launcher?.env).toEqual({ ARIADNE_SETUP_COMMAND: command });
    const script = Buffer.from(launcher?.args.at(-1) ?? '', 'base64').toString(
      'utf16le',
    );
    expect(script).toContain('0x2000');
    expect(script).toContain('/d /s /c');
    expect(script).not.toContain(command);
  });
});
