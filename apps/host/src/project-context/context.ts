import {
  cutInstructions,
  type Project,
  type RepositoryState,
} from '@ariadne/contracts';
import type { IdentityStore } from '../identities/store.ts';
import type { WorkspaceDb } from '../db/index.ts';
import { projectRepositoryStates } from '../repository-state/state.ts';
import type { ProjectStore } from '../projects.ts';
import type { ProjectInstructionsStore } from './instructions.ts';
import type { ProjectMemoryStore } from './memory.ts';
import type { SharedFolders } from './shared-folder.ts';

/** A page's text as `project_context` shows it. */
interface ContextPage {
  pageId: string;
  text: string;
  /** Only the start is here: `read_page` reads the rest. */
  cut: boolean;
}

/** Everything a project tells its chats and agents, read now. */
export interface ProjectContext {
  project: Pick<Project, 'id' | 'name'>;
  /** Who the project works as. */
  identity: string;
  instructions: {
    /** The Instructions page, if the project has one. */
    pageId: string | null;
    /** What it says; undefined when it says nothing yet. */
    page: ContextPage | undefined;
    /** Chats and runs are sent it (it says something and is not set aside). */
    followed: boolean;
    /** The user chose to follow a repository's file only. */
    fileOnly: boolean;
  };
  memory: {
    project: ContextPage | undefined;
    /** The user's own Memory page, unless the project leaves it out. */
    personal: ContextPage | undefined;
    usesPersonal: boolean;
  };
  sharedFolder: { path: string; present: boolean } | undefined;
  repositories: RepositoryState[];
  /** Git is installed: without it no folder reads as a repository. */
  git: boolean;
}

/** What `project_context` reads from, as the MCP tool sees it. */
export interface ProjectContextReader {
  /** The project's context now. Throws when the project is gone. */
  read(projectId: string): Promise<ProjectContext>;
}

/**
 * Reads a project's context in one place for `project_context` (#1085):
 * the same pages, folder and repositories chats and runs are told about,
 * but as they are now, so an agent can look again after a long run.
 * Reading keeps no page version and changes nothing.
 */
export function projectContextReader({
  db,
  projects,
  identities,
  instructions,
  projectMemory,
  sharedFolders,
}: {
  db: Pick<WorkspaceDb, 'select'>;
  projects: Pick<ProjectStore, 'get'>;
  identities: Pick<IdentityStore, 'resolve'>;
  instructions: Pick<ProjectInstructionsStore, 'read' | 'markdownOf'>;
  projectMemory: Pick<
    ProjectMemoryStore,
    'projectText' | 'personalText' | 'usesPersonal'
  >;
  sharedFolders: Pick<SharedFolders, 'check' | 'forRun'>;
}): ProjectContextReader {
  return {
    async read(projectId) {
      const project = projects.get(projectId);
      const state = instructions.read(projectId);
      const markdown = instructions.markdownOf(projectId);
      const cut =
        markdown === undefined ? undefined : cutInstructions(markdown);
      const memory = projectMemory.projectText(projectId);
      const personal = projectMemory.personalText(projectId);
      await sharedFolders.check(projectId);
      const repositories = await projectRepositoryStates(project, db);
      return {
        project: { id: project.id, name: project.name },
        identity: identities.resolve(project.identityId).name,
        instructions: {
          pageId: state.pageId,
          page:
            state.pageId !== null && cut
              ? { pageId: state.pageId, text: cut.text, cut: cut.cut }
              : undefined,
          followed: state.followed,
          fileOnly: state.fileOnly,
        },
        memory: {
          project: memory && {
            pageId: memory.pageId,
            text: memory.text,
            cut: memory.cut,
          },
          personal,
          usesPersonal: projectMemory.usesPersonal(projectId),
        },
        sharedFolder: sharedFolders.forRun(projectId),
        repositories: repositories.repositories,
        git: repositories.git,
      };
    },
  };
}
