import type { RunPermissionMode } from '@ariadne/contracts';

/**
 * What each permission mode lets the agent do without asking, in the words
 * the new run form, a schedule and a project's defaults show.
 */
export const PERMISSION_MODE_LABEL: Record<RunPermissionMode, string> = {
  ask: 'Ask before any change',
  acceptEdits: 'Edit files, ask before commands',
  plan: 'Only read and plan',
};
