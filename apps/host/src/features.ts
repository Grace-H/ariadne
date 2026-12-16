import { aiFeature } from './ai/rpc.ts';
import { artifactFeature } from './artifacts/rpc.ts';
import { anchorFeature } from './anchors/rpc.ts';
import { backlinkFeature } from './backlinks/rpc.ts';
import { backupFeature } from './backups/rpc.ts';
import { browserHistoryFeature } from './browser/history-rpc.ts';
import { browserFeature } from './browser/rpc.ts';
import { calendarFeature } from './calendars/rpc.ts';
import { clipFeature } from './clips.ts';
import { commentFeature } from './comment-rpc.ts';
import { connectionFeature } from './ai/connections.ts';
import { toolInstallFeature } from './tool-install/rpc.ts';
import { conversationFeature } from './conversations/rpc.ts';
import { dailyFeature } from './daily.ts';
import { databaseFeature } from './databases/rpc.ts';
import { diagnosticsFeature } from './diagnostics/rpc.ts';
import { resourcesFeature } from './resources/rpc.ts';
import { fileFeature } from './files/rpc.ts';
import type { HostContext } from './host-feature.ts';
import { identityFeature } from './identities/rpc.ts';
import { improveFeature } from './improve/rpc.ts';
import { captureFeature } from './capture/rpc.ts';
import { linkFeature } from './links.ts';
import { mailFeature } from './mail/rpc.ts';
import { memoryFeature } from './memory.ts';
import { confirmationsFeature } from './confirmations/rpc.ts';
import { needsYouFeature } from './needs-you/rpc.ts';
import { pageFeature } from './page-rpc.ts';
import { projectFileFeature } from './project-files/rpc.ts';
import { projectActivityFeature } from './project-activity/rpc.ts';
import { projectContextFeature } from './project-context/rpc.ts';
import { projectMemoryFeature } from './project-context/memory-rpc.ts';
import { projectSharedFolderFeature } from './project-context/shared-folder-rpc.ts';
import { sharedFileFeature } from './shared-files/rpc.ts';
import { agentNoteFeature } from './project-context/agent-notes-rpc.ts';
import { projectFeature } from './project-rpc.ts';
import { promptFeature } from './runs/prompt-rpc.ts';
import { runCommentFeature } from './runs/comment-rpc.ts';
import { rewriteFeature } from './rewrite/rpc.ts';
import { runFeature } from './runs/rpc.ts';
import { sampleFeature } from './sample/rpc.ts';
import { scheduleFeature } from './runs/schedule-rpc.ts';
import { repositoryCloneFeature } from './repository-clone/rpc.ts';
import { projectContextToolFeature } from './project-context/context-rpc.ts';
import { repositoryStateFeature } from './repository-state/rpc.ts';
import { taskTemplateFeature } from './tasks/templates.ts';
import { savedViewFeature } from './tasks/saved-views.ts';
import { searchFeature } from './search-rpc.ts';
import { searchRunFeature } from './search-run/rpc.ts';
import { shortcutFeature } from './shortcut-rpc.ts';
import { taskFeature } from './tasks/rpc.ts';
import { settingsFeature } from './settings/rpc.ts';
import { usageFeature } from './usage/rpc.ts';

/**
 * Every part of the host, each from its own module. A new feature adds one
 * line here; `startHost` serves their methods and closes them in this order.
 */
export function startFeatures(context: HostContext) {
  const confirmations = confirmationsFeature(context);
  const ask = confirmations.confirmations.ask;
  const runs = runFeature(context, ask);
  const needsYou = needsYouFeature(context, runs.agentRuns);
  const backups = backupFeature(context);
  const projectFiles = projectFileFeature(context);
  const mail = mailFeature(context);
  const calendars = calendarFeature(context);
  const backlinks = backlinkFeature(context);
  const settings = settingsFeature(context, calendars.agentTools.calendars);
  const usage = usageFeature(context);
  const browserHistory = browserHistoryFeature(context, ask);
  const resources = resourcesFeature();
  const sharedFiles = sharedFileFeature(context);
  const projectContextTool = projectContextToolFeature(context, runs.agentRuns);
  return [
    confirmations,
    settings,
    pageFeature(context),
    backlinks,
    anchorFeature(backlinks.agentTools.backlinks.anchors),
    databaseFeature(context, ask),
    searchFeature(context),
    searchRunFeature(context, {
      runs: runs.agentTools.runSearch,
      mail: mail.agentTools.mail,
      calendars: calendars.agentTools.calendars.store,
      sites: browserHistory.agentTools.browserSites,
    }),
    taskFeature(context),
    taskTemplateFeature(context),
    savedViewFeature(context),
    dailyFeature(context),
    projectFeature(context, runs.agentRuns.copies),
    projectActivityFeature(context),
    projectContextFeature(context),
    projectMemoryFeature(context),
    projectSharedFolderFeature(context),
    repositoryCloneFeature(context),
    repositoryStateFeature(context),
    sharedFiles,
    sampleFeature(context),
    projectFiles,
    captureFeature(context),
    shortcutFeature(context),
    fileFeature(context, backups.backups),
    linkFeature(context),
    clipFeature(context),
    aiFeature(context),
    connectionFeature(context, runs.agentRuns),
    identityFeature(context),
    toolInstallFeature(context),
    commentFeature(context),
    // Before runs, so it stops starting runs before they close.
    scheduleFeature(context, runs.agentRuns),
    promptFeature(context),
    // Before runs, so runs ending at shutdown are left for the next start.
    needsYou,
    runs,
    runCommentFeature(context, runs.agentRuns),
    improveFeature(context, runs.agentRuns),
    agentNoteFeature(context, runs.agentRuns),
    projectContextTool,
    conversationFeature(context, {
      needsYou: needsYou.agentTools.needsYou,
      projectFiles: projectFiles.agentTools.projectFiles,
      mail: mail.agentTools.mail,
      calendars: calendars.agentTools.calendars,
      backlinks: backlinks.agentTools.backlinks,
      settings: settings.agentTools.settings,
      usage: usage.agentTools.usage,
      browserSites: browserHistory.agentTools.browserSites,
      ask,
      resources: resources.agentTools.resources,
      sharedFiles: sharedFiles.agentTools.sharedFiles,
      projectContext: projectContextTool.agentTools.projectContext,
    }),
    rewriteFeature(context),
    memoryFeature(context),
    browserFeature(),
    browserHistory,
    backups,
    artifactFeature(context),
    calendars,
    mail,
    diagnosticsFeature(context),
    resources,
    usage,
  ] as const;
}
