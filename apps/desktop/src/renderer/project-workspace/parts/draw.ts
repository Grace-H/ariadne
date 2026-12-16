import type {
  Project,
  ProjectInstructions,
  ProjectMemory,
  ProjectRepositoryInstructions,
  SharedFolderState,
} from '@ariadne/contracts';
import { isArchived } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { icon, type IconName } from '../../icons.ts';
import { instructionsTile } from '../../project-instructions/instructions-text.ts';
import { memoryTile } from '../../project-memory/memory-text.ts';
import {
  sharedTile,
  type SharedTile,
} from '../../project-shared-files/shared-text.ts';
import { askRepositories, type AskActions } from './ask-repository.ts';
import {
  readyBlock,
  repairButtons,
  type ReadyActions,
  type ReadyState,
} from './draw-ready.ts';
import { folderName, repositoriesTile } from '../workspace-state.ts';

/** What the strip's buttons do. */
export interface StripActions extends AskActions, ReadyActions {
  /** Opens the project's settings at its linked folders. */
  editFolders(): void;
  /** Looks at the folders again after a look failed. */
  retry(): void;
  /** Opens the project's Instructions page, making it first if need be. */
  openInstructions(project: Project): void;
  /** Opens the project's Memory page, making it first if need be. */
  openMemory(project: Project): void;
  /** Opens the Memory page and asks AI for a shorter one (**Tidy memory**). */
  tidyMemory(project: Project): void;
  /**
   * Opens the shared folder in the system file manager, making it first
   * when there is none.
   */
  openShared(project: Project): void;
  /** Opens the project's settings at Shared files. */
  editShared(): void;
}

/** What the strip draws: the project, and what the host last found. */
export interface StripState extends ReadyState {
  /** Why the last look failed, if it did. */
  failed: string | undefined;
  /** Its instructions as the host last told, or undefined until it did. */
  instructions: ProjectInstructions | undefined;
  /** Why the instructions couldn't be read, if they couldn't. */
  instructionsFailed?: string | undefined;
  /** Its memory as the host last told, or undefined until it did. */
  memory?: ProjectMemory | undefined;
  /** Why the memory couldn't be read, if it couldn't. */
  memoryFailed?: string | undefined;
  /** Its repositories' own instruction files, once the host told. */
  repositories?: ProjectRepositoryInstructions | undefined;
}

/** How many linked folders the Repositories tile lists before `N more`. */
export const TILE_LINES = 3;

function tileHead(title: string, name: IconName): HTMLElement {
  return el(
    'span',
    { className: 'workspace-tile-head' },
    icon(name),
    el('span', { className: 'workspace-tile-title', textContent: title }),
  );
}

function instructionsButton(
  { project, instructions, instructionsFailed }: StripState,
  actions: StripActions,
): HTMLElement {
  const tile = instructionsTile(instructions, instructionsFailed);
  const b = button('', () => actions.openInstructions(project), {
    className: [
      'workspace-tile',
      ...(tile.empty ? ['empty'] : []),
      ...(tile.warn ? ['warn'] : []),
    ].join(' '),
    title: tile.empty
      ? 'Make the project’s Instructions page'
      : 'Open the project’s Instructions page',
  });
  b.dataset.focusKey = 'tile:instructions';
  b.setAttribute(
    'aria-label',
    `Instructions: ${tile.status}. ${tile.empty ? 'Write instructions' : 'Edit instructions'}`,
  );
  b.append(
    tileHead('Instructions', 'instructions'),
    el('span', {
      className: 'workspace-tile-status',
      textContent: tile.status,
    }),
  );
  return el('li', {}, b);
}

function memoryButton(
  { project, memory, memoryFailed }: StripState,
  actions: StripActions,
): HTMLElement {
  const tile = memoryTile(memory, memoryFailed);
  const b = button('', () => actions.openMemory(project), {
    className: [
      'workspace-tile',
      ...(tile.empty ? ['empty'] : []),
      ...(tile.warn ? ['warn'] : []),
    ].join(' '),
    title: tile.empty
      ? 'Start the project’s Memory page'
      : 'Open the project’s Memory page',
  });
  b.dataset['focusKey'] = 'tile:memory';
  const said = tile.news ? `${tile.status}, ${tile.news}` : tile.status;
  b.setAttribute(
    'aria-label',
    `Memory: ${said}. ${tile.empty ? 'Start memory' : 'Open memory'}`,
  );
  b.append(
    tileHead('Memory', 'memory'),
    el('span', {
      className: 'workspace-tile-status',
      textContent: tile.status,
    }),
    ...(tile.news
      ? [
          el('span', {
            className: 'workspace-tile-news',
            textContent: tile.news,
          }),
        ]
      : []),
  );
  if (!tile.tidy) return el('li', {}, b);
  // A button of its own beside the tile: a button can't hold another.
  const tidy = button('Tidy memory', () => actions.tidyMemory(project), {
    className: 'quiet small workspace-tile-action',
    title: 'Ask AI for a shorter Memory page, to accept or undo',
  });
  tidy.dataset['focusKey'] = 'tile:tidy-memory';
  return el('li', { className: 'workspace-tile-with-action' }, b, tidy);
}

/** What the Shared files tile says it does when clicked, in its title and name. */
function sharedWords(tile: SharedTile): { title: string; verb: string } {
  if (tile.empty)
    return {
      title: 'Make a shared folder in Documents › Ariadne and list its files',
      verb: 'Make a shared folder',
    };
  if (tile.missing)
    return {
      title: 'Make it again or find it in the project’s settings',
      verb: 'Fix in settings',
    };
  return { title: 'List the shared files below', verb: 'Show files' };
}

/** The shared folder's name under the tile's status, marked when it went. */
function sharedLine(
  tile: SharedTile,
  shared: SharedFolderState | undefined,
): HTMLElement[] {
  if (!tile.name || !shared || shared.state === 'none') return [];
  const line = el(
    'span',
    {
      className: tile.missing ? 'workspace-line missing' : 'workspace-line',
      title: shared.path,
    },
    el('span', { className: 'workspace-line-name', textContent: tile.name }),
  );
  return [el('span', { className: 'workspace-lines' }, line)];
}

function sharedButton(
  { project, shared, sharedFailed }: StripState,
  actions: StripActions,
): HTMLElement {
  const tile = sharedTile(shared, sharedFailed);
  const archived = isArchived(project);
  const settings = tile.missing || (tile.empty && archived);
  const words = sharedWords(tile);
  const b = button(
    '',
    () => (settings ? actions.editShared() : actions.openShared(project)),
    {
      className: [
        'workspace-tile',
        ...(tile.empty ? ['empty'] : []),
        ...(tile.warn ? ['warn'] : []),
      ].join(' '),
      title: words.title,
    },
  );
  b.dataset['focusKey'] = 'tile:shared';
  b.setAttribute('aria-label', `Shared files: ${tile.status}. ${words.verb}`);
  b.append(
    tileHead('Shared files', 'sharedFiles'),
    el('span', {
      className: 'workspace-tile-status',
      textContent: tile.status,
    }),
    ...sharedLine(tile, shared),
  );
  if (!tile.missing || archived) return el('li', {}, b);
  const remake = button('Make it again', () => actions.remakeShared(project), {
    className: 'quiet small workspace-tile-action',
    title: 'Make the shared folder again where it was',
  });
  remake.dataset['focusKey'] = 'tile:remake-shared';
  return el('li', { className: 'workspace-tile-with-action' }, b, remake);
}

/** Under the Repositories tile: a way to repair each folder that went missing. */
function repairRows(
  project: Project,
  paths: readonly string[],
  actions: StripActions,
): HTMLElement {
  return el(
    'div',
    { className: 'workspace-repairs' },
    ...paths.slice(0, TILE_LINES).map((path) => {
      const [find, again] = repairButtons(project, path, actions);
      find.dataset['focusKey'] = `tile:find:${path}`;
      if (again) again.dataset['focusKey'] = `tile:again:${path}`;
      for (const each of [find, again])
        if (each) each.className = 'quiet small';
      return el(
        'span',
        { className: 'workspace-repair' },
        el('span', {
          className: 'workspace-repair-name',
          textContent: folderName(path),
          title: path,
        }),
        find,
        ...(again ? [again] : []),
      );
    }),
  );
}

function repositoriesButton(
  { project, found, failed }: StripState,
  actions: StripActions,
): HTMLElement {
  const tile = repositoriesTile(project, found);
  const b = button('', () => actions.editFolders(), {
    className: tile.empty ? 'workspace-tile empty' : 'workspace-tile',
    title: 'Change linked folders in the project’s settings',
  });
  b.dataset.focusKey = 'tile:repositories';
  const status = el('span', {
    className: 'workspace-tile-status',
    textContent: failed ? 'Couldn’t check the folders' : tile.status,
  });
  b.setAttribute(
    'aria-label',
    `Repositories: ${status.textContent}. Change linked folders`,
  );
  b.append(tileHead('Repositories', 'repository'), status);
  const lines = tile.lines.slice(0, TILE_LINES).map((line) =>
    el(
      'span',
      {
        className: line.missing ? 'workspace-line missing' : 'workspace-line',
        title: line.path,
      },
      el('span', { className: 'workspace-line-name', textContent: line.name }),
      ...(line.detail
        ? [
            el('span', {
              className: line.branch
                ? 'workspace-line-detail branch'
                : 'workspace-line-detail',
              textContent: line.detail,
            }),
          ]
        : []),
    ),
  );
  const more = tile.lines.length - TILE_LINES;
  if (more > 0)
    lines.push(
      el('span', { className: 'workspace-line', textContent: `${more} more` }),
    );
  if (lines.length > 0)
    b.append(el('span', { className: 'workspace-lines' }, ...lines));
  const missing = tile.lines.filter((line) => line.missing);
  if (missing.length === 0 || isArchived(project)) return el('li', {}, b);
  return el(
    'li',
    { className: 'workspace-tile-with-repairs' },
    b,
    repairRows(
      project,
      missing.map((line) => line.path),
      actions,
    ),
  );
}

/** Why the folders couldn't be checked, and a way to try again. */
function failedRow(why: string, actions: StripActions): HTMLElement {
  const again = button('Try again', () => actions.retry(), {
    className: 'small',
  });
  again.dataset.focusKey = 'retry';
  return el(
    'p',
    { className: 'workspace-failed' },
    el('span', { textContent: `Couldn’t check the folders: ${why}` }),
    again,
  );
}

/**
 * The strip's content: Ready to work, if anything is missing, the
 * repositories to ask about, then the tiles.
 */
export function stripContent(
  state: StripState,
  actions: StripActions,
): HTMLElement[] {
  const ready = readyBlock(state, actions);
  const tiles = el('ul', { className: 'workspace-tiles' });
  tiles.setAttribute('aria-label', 'Workspace');
  tiles.append(
    instructionsButton(state, actions),
    memoryButton(state, actions),
    sharedButton(state, actions),
    repositoriesButton(state, actions),
  );
  return [
    ...(ready ? [ready] : []),
    ...askRepositories(state.project, state.repositories, actions),
    tiles,
    ...(state.failed ? [failedRow(state.failed, actions)] : []),
  ];
}
