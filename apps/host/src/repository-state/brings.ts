import {
  MAX_BRINGS,
  type Project,
  type ProjectRepositoryBrings,
  type RepositoryBrings,
} from '@ariadne/contracts';
import { lstat, open, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { repositoryOf } from '../git.ts';
import { folderExists } from '../project-folder-paths.ts';

/*
 * What a repository brings that agents working in it pick up by themselves
 * (#1083): the MCP servers of its `.mcp.json`, its skills and the hooks in
 * its Claude Code settings. Names only, so the user sees what is there
 * before a run starts; nothing is run or approved here (that is #904's).
 */

/** Largest file read for names; bigger ones are left out. */
const MAX_FILE_BYTES = 256_000;
/** Folders looked into for skills: Claude Code's and the shared agents one. */
const SKILL_FOLDERS = ['.claude/skills', '.agents/skills'] as const;

/** A name for the screen: one line, no control characters, capped. */
function clean(name: string): string {
  const printable = [...name.slice(0, 200)].map((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127 ? ' ' : char;
  });
  return printable.join('').trim().slice(0, 100);
}

function names(list: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const each of list) {
    const name = clean(each);
    if (name) seen.add(name);
    if (seen.size >= MAX_BRINGS) break;
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/** The parsed JSON file at `path`, or undefined when it is missing, big or not JSON. */
async function readJson(path: string): Promise<unknown> {
  let file;
  try {
    // Only a regular file: opening a pipe or device would wait for ever.
    if (!(await lstat(path)).isFile()) return undefined;
    file = await open(path, 'r');
  } catch {
    return undefined;
  }
  try {
    const { size } = await file.stat();
    if (size > MAX_FILE_BYTES) return undefined;
    return JSON.parse(await file.readFile('utf8'));
  } catch {
    return undefined;
  } finally {
    await file.close();
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The keys of the object at `key` in `json`; none when it is not one. */
function keysOf(json: unknown, key: string): string[] {
  const inner = isRecord(json) ? json[key] : undefined;
  return isRecord(inner) ? Object.keys(inner) : [];
}

async function skillsIn(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const folder of SKILL_FOLDERS) {
    const dir = join(root, folder);
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.slice(0, 200)) {
      if (!entry.isDirectory()) continue;
      const has = await open(join(dir, entry.name, 'SKILL.md'), 'r')
        .then((file) => file.close())
        .then(() => true)
        .catch(() => false);
      if (has) found.push(entry.name);
    }
  }
  return found;
}

/** What the repository at `root` brings. */
async function bringsOf(root: string): Promise<RepositoryBrings> {
  const [mcp, settings, skills] = await Promise.all([
    readJson(join(root, '.mcp.json')),
    readJson(join(root, '.claude', 'settings.json')),
    skillsIn(root),
  ]);
  return {
    root,
    name: basename(root).slice(0, 300),
    mcpServers: names(keysOf(mcp, 'mcpServers')),
    skills: names(skills),
    hooks: names(keysOf(settings, 'hooks')),
  };
}

/** What each repository the project's linked folders are in brings. */
export async function projectBrings(
  project: Project,
): Promise<ProjectRepositoryBrings> {
  const roots = new Set<string>();
  await Promise.all(
    project.folders.map(async (folder) => {
      if (!(await folderExists(folder.path))) return;
      const repository = await repositoryOf(folder.path).catch(() => undefined);
      if (repository) roots.add(repository.root);
    }),
  );
  const repositories = await Promise.all([...roots].map(bringsOf));
  return { projectId: project.id, repositories };
}
