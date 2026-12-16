import type { RunHarness } from '@ariadne/contracts';
import { claudeEnv, defaultQuery } from '../../claude-code/claude-code.ts';
import { findClaude } from '../../claude-code/claude-program.ts';
import { codexAccess } from '../../codex/codex.ts';
import type { AgentRunsOptions } from '../agent-runs-options.ts';
import { ClaudeHarness } from './claude.ts';
import { CloudHarness } from './cloud.ts';
import { CodexCloudHarness } from './codex-cloud.ts';
import { computerHarnesses } from './computer.ts';
import type { Harness } from './harness.ts';

export type RunHarnesses = {
  /** One per agent, for runs on this computer. */
  computer: Record<RunHarness, Harness>;
  /** The agents that also run in the cloud. */
  cloud: { claude: CloudHarness; codex: CodexCloudHarness };
};

/** Every harness a run can work through, from the runs' options. */
export function runHarnesses({
  query = defaultQuery,
  askClaudeModels,
  claudePath = process.env['ARIADNE_CLAUDE_PATH'] || undefined,
  findClaudePath = findClaude,
  env = claudeEnv(process.env),
  codex = {},
  acp = {},
  cloud = {},
}: AgentRunsOptions): RunHarnesses {
  // Looked for at each start, so installing Claude Code needs no restart.
  const path = claudePath ? () => Promise.resolve(claudePath) : findClaudePath;
  const claude = new ClaudeHarness({
    query,
    askModels: askClaudeModels,
    path,
    env,
  });
  const codexStart = codexAccess(codex);
  return {
    computer: computerHarnesses(claude, codexStart, acp),
    cloud: {
      claude: new CloudHarness({ path, env, ...cloud }),
      codex: new CodexCloudHarness(codexStart),
    },
  };
}
