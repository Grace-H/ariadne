import type { HostContext, HostFeature } from '../host-feature.ts';
import type { AgentRuns } from '../runs/runs.ts';
import { projectContextReader } from './context.ts';
import type { ProjectContextTools } from './mcp.ts';

/**
 * `project_context` for agents and the chat (#1085): the project's
 * Instructions, Memory, shared folder, repositories and identity, read
 * now. It has no methods of the app's own: the app shows the same things
 * on project home and in Settings.
 */
export function projectContextToolFeature(
  { db, workspace }: Pick<HostContext, 'db' | 'workspace'>,
  runs: Pick<AgentRuns, 'get'>,
): HostFeature<never> & {
  agentTools: { projectContext: ProjectContextTools };
} {
  const reader = projectContextReader({
    db,
    projects: workspace.projects,
    identities: workspace.identities,
    instructions: workspace.instructions,
    projectMemory: workspace.projectMemory,
    sharedFolders: workspace.sharedFolders,
  });
  return {
    handlers: {},
    agentTools: {
      projectContext: {
        ...reader,
        projectOfRun: (runId) => runs.get(runId).projectId,
      },
    },
  };
}
