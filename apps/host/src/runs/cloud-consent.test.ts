import { CLOUD_CONTEXT_VERSION } from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { cloudConsents } from '../db/cloud-consent-schema.ts';
import {
  cloudRepository,
  codexStandIn,
  SIGNED_IN,
  standIn,
} from './cloud-test-setup.ts';
import { fakeCodex } from './codex-stand-in.ts';
import {
  create,
  database,
  fakeClaude,
  givenInstructions,
  projectId,
  projects,
  until,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

const INSTRUCTIONS = 'INSTR-7f3a-marker';
const PERSONAL = 'PERSONAL-91bc-marker';
const PROJECT = 'PROJMEM-52de-marker';
const page = (text: string) => ({
  text,
  told: {
    pageId: '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
    versionId: 1,
    versionAt: '2026-12-12T07:00:00.000Z',
    chars: text.length,
    cut: false,
  },
});
const memories = (personalOn = true) => ({
  personal: personalOn ? page(PERSONAL) : undefined,
  project: page(PROJECT),
});
const MARKERS = [INSTRUCTIONS, PERSONAL, PROJECT];
const sent = (text: string) =>
  MARKERS.filter((marker) => text.includes(marker));

describe.skipIf(process.platform === 'win32')('cloud consent', () => {
  beforeEach(() => {
    cloudRepository();
    projects.update(projectId, { cloudRuns: true, codexCloudRuns: true });
  });

  async function claudeRun(
    approve: (runs: ReturnType<typeof create>) => void,
    personalOn = true,
  ) {
    const claude = standIn(SIGNED_IN);
    const runs = create(
      fakeClaude(() => []),
      {
        claudePath: claude.path,
        instructions: () => givenInstructions(INSTRUCTIONS),
        memories: () => memories(personalOn),
      },
    );
    approve(runs);
    const { id } = await runs.start({
      projectId,
      prompt: 'Make the jump higher',
      permissionMode: 'acceptEdits',
      where: 'cloud',
    });
    await until(runs, () => runs.get(id).status === 'cloud');
    return { runs, id, claude };
  }

  async function codexRun(approve: (runs: ReturnType<typeof create>) => void) {
    const codex = codexStandIn();
    const appServer = fakeCodex(() => {});
    const runs = create(
      fakeClaude(() => []),
      {
        codex: {
          path: () => Promise.resolve(codex.path),
          spawn: appServer.spawn,
        },
        instructions: () => givenInstructions(INSTRUCTIONS),
        memories: () => memories(),
      },
    );
    approve(runs);
    const { id } = await runs.start({
      projectId,
      prompt: 'Make the jump higher',
      permissionMode: 'acceptEdits',
      where: 'cloud',
      harness: 'codex',
    });
    await until(runs, () => runs.get(id).status === 'cloud');
    return { runs, id, codex };
  }

  it('sends no source to Claude Code before any is approved', async () => {
    const { claude, id, runs } = await claudeRun(() => {});
    expect(claude.calls()[0]?.args).toEqual(['--cloud=Make the jump higher']);
    expect(runs.get(id).told?.instructions ?? null).toBeNull();
  });

  it('sends no source to Codex before any is approved', async () => {
    const { codex } = await codexRun(() => {});
    expect(sent(codex.calls()[0]?.input ?? '')).toEqual([]);
  });

  it('sends only the approved sources to Claude Code', async () => {
    const { claude } = await claudeRun((runs) =>
      runs.approveCloudContext(projectId, 'claude', ['projectMemory']),
    );
    expect(sent(claude.calls()[0]?.args.join(' ') ?? '')).toEqual([PROJECT]);
  });

  it('sends only the approved sources to Codex, and Anthropic’s approval is not OpenAI’s', async () => {
    const { codex } = await codexRun((runs) => {
      runs.approveCloudContext(projectId, 'claude', [
        'instructions',
        'personalMemory',
        'projectMemory',
      ]);
      runs.approveCloudContext(projectId, 'codex', ['personalMemory']);
    });
    expect(sent(codex.calls()[0]?.input ?? '')).toEqual([PERSONAL]);
  });

  it('leaves out personal Memory when the project turned it off, even if approved', async () => {
    const { claude } = await claudeRun(
      (runs) =>
        runs.approveCloudContext(projectId, 'claude', [
          'instructions',
          'personalMemory',
          'projectMemory',
        ]),
      false,
    );
    expect(sent(claude.calls()[0]?.args.join(' ') ?? '')).toEqual([
      INSTRUCTIONS,
      PROJECT,
    ]);
  });

  it('asks again after a consent saved before versions, and sends nothing', async () => {
    const { claude, runs } = await claudeRun((runs) => {
      runs.approveCloudContext(projectId, 'claude', ['instructions']);
      database.db
        .update(cloudConsents)
        .set({ version: CLOUD_CONTEXT_VERSION - 1 })
        .where(eq(cloudConsents.projectId, projectId))
        .run();
    });
    expect(runs.cloudContext(projectId, 'claude').approved).toBeNull();
    expect(sent(claude.calls()[0]?.args.join(' ') ?? '')).toEqual([]);
  });

  it('lists the sources with previews and the approval', () => {
    const runs = create(
      fakeClaude(() => []),
      {
        instructions: () => givenInstructions(INSTRUCTIONS),
        memories: () => memories(false),
      },
    );
    expect(runs.cloudContext(projectId, 'claude')).toEqual({
      available: [
        expect.objectContaining({
          source: 'instructions',
          preview: INSTRUCTIONS,
        }),
        expect.objectContaining({ source: 'projectMemory', preview: PROJECT }),
      ],
      approved: null,
    });
    expect(
      runs.approveCloudContext(projectId, 'claude', ['instructions']).approved,
    ).toEqual(['instructions']);
  });

  it('refuses to send instructions to a cloud run that was not approved them', async () => {
    const { id, runs } = await claudeRun(() => {});
    await expect(runs.sendInstructions(id)).rejects.toThrow(/not approved/);
  });

  it('sends nothing unapproved on a reply after a start', async () => {
    const { claude, id, runs } = await claudeRun((r) =>
      r.approveCloudContext(projectId, 'claude', ['instructions']),
    );
    runs.approveCloudContext(projectId, 'claude', []);
    await runs.reply(id, 'Also add a sound');
    await until(runs, () => runs.get(id).status === 'cloud');
    expect(sent(claude.calls()[1]?.input ?? '')).toEqual([]);
  });
});
