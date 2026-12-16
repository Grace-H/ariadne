import { type Project, type SidebarPart } from '@ariadne/contracts';
import type { ProjectInstructionsStore } from './project-context/instructions.ts';
import type { ProjectStore } from './projects.ts';

/** Longest project name (`ProjectName`). */
const MAX_NAME = 100;

/** The parts that mean the same in any project; the others point at the source's own pages and views. */
const SHARED_PARTS = new Set<SidebarPart['type']>([
  'agents',
  'code',
  'favourites',
  'pages',
  'link',
  'search',
]);

/** A name for the copy of `name`: `Game copy`, cut to fit. */
export function copyName(name: string): string {
  const suffix = ' copy';
  return `${name.slice(0, MAX_NAME - suffix.length).trimEnd()}${suffix}`;
}

/**
 * **Duplicate project** (#1084): a new project with the source's way of
 * working, so a second game can start as the first one did: its icon,
 * colour, AI model, identity, run defaults, cloud choices, sidebar and
 * Instructions. Its memory, files, folders, pages and tasks stay with the
 * source.
 */
export function duplicateProject(
  {
    projects,
    instructions,
  }: {
    projects: Pick<ProjectStore, 'get' | 'add' | 'update' | 'delete'>;
    instructions: Pick<ProjectInstructionsStore, 'copy'>;
  },
  id: string,
  name: string | undefined,
  origin?: unknown,
): Project {
  const source = projects.get(id);
  const made = projects.add(
    {
      name: name ?? copyName(source.name),
      icon: source.icon,
      color: source.color,
    },
    origin,
  );
  const sidebar = source.sidebar;
  try {
    const copied = projects.update(
      made.id,
      {
        ai: source.ai,
        identityId: source.identityId,
        cloudRuns: source.cloudRuns,
        codexCloudRuns: source.codexCloudRuns,
        ...(source.runDefaults ? { runDefaults: source.runDefaults } : {}),
        ...(sidebar
          ? {
              sidebar: {
                views: sidebar.views,
                tiles: sidebar.tiles,
                ...(sidebar.parts
                  ? {
                      parts: sidebar.parts.filter((part) =>
                        SHARED_PARTS.has(part.type),
                      ),
                    }
                  : {}),
                ...(sidebar.width != null ? { width: sidebar.width } : {}),
              },
            }
          : {}),
      },
      origin,
    );
    instructions.copy(id, made.id);
    return copied;
  } catch (error) {
    // Nothing half-made is left behind.
    projects.delete(made.id, origin);
    throw error;
  }
}
