import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  registerDiagnosticsTools,
  registerResourceTool,
} from './diagnostics/mcp.ts';
import type { WorkspaceTools } from './mcp.ts';
import { registerSettingsTools } from './settings/mcp.ts';
import { registerUsageTools } from './usage/mcp.ts';

/** Tools about Ariadne itself: diagnostics, resource use, settings and AI usage. */
export function registerAboutAriadne(
  server: McpServer,
  {
    diagnostics,
    resources,
    settings,
    usage,
    projects,
  }: Pick<
    WorkspaceTools,
    'diagnostics' | 'resources' | 'settings' | 'usage' | 'projects'
  >,
): void {
  if (diagnostics) registerDiagnosticsTools(server, diagnostics);
  if (resources) registerResourceTool(server, resources);
  if (settings) registerSettingsTools(server, settings);
  if (usage) registerUsageTools(server, usage, projects);
}
