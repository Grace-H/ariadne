import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WorkspaceTools } from './mcp.ts';
import { registerProjectFileTools } from './project-files/mcp.ts';
import { registerSharedFileTools } from './shared-files/mcp.ts';

/** Tools for projects' linked folders and shared folders, when given. */
export function registerFolderTools(
  server: McpServer,
  {
    projects,
    projectFiles,
    sharedFiles,
  }: Pick<WorkspaceTools, 'projects' | 'projectFiles' | 'sharedFiles'>,
): void {
  if (projectFiles) registerProjectFileTools(server, projects, projectFiles);
  if (sharedFiles) registerSharedFileTools(server, sharedFiles, projects);
}
