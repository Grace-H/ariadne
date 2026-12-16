/**
 * The changes Edit sidebar makes (#1220): each is a `changeParts` (the rules
 * the assistant's tool uses too), saved at once, said aloud and announced
 * with an Undo. The steps are kept for Ctrl+Z.
 */
import {
  changeParts,
  sidebarParts,
  type Project,
  type SidebarChange,
  type SidebarFacts,
  type SidebarPart,
  type SidebarSettings,
} from '@ariadne/contracts';
import type { ShowNotice } from '../notice.ts';

/** One saved state to go back to. */
interface Step {
  projectId: string;
  parts: readonly SidebarPart[];
  tiles: boolean;
  /** What the change made, to see whether something else changed it since. */
  after?: string;
}

export interface EditChangesOptions {
  /** The project being edited, as it is now. */
  current(): Project | undefined;
  facts(project: Project): SidebarFacts;
  /** Saves part of a project's sidebar; it shows at once. */
  save(project: Project, changes: Partial<SidebarSettings>): void;
  showNotice: ShowNotice;
  /** Tells screen readers what happened. */
  say(text: string): void;
  /** Puts the keyboard on the control with this `data-focus-key`. */
  focus(key: string): void;
}

export interface EditChanges {
  /** Makes `changes` the project's sidebar, with an Undo; false for a refusal. */
  apply(
    project: Project,
    changes: Partial<SidebarSettings>,
    summary: string,
    focusKey?: string,
  ): void;
  /** Makes one change to the parts; says why when it can't. */
  change(project: Project, request: SidebarChange, focusKey?: string): boolean;
  /** Puts a change back; the newest one when no step is given. */
  undoLast(): void;
  /** Forgets the steps, when editing ends. */
  clear(): void;
}

const MAX_STEPS = 30;

/** The parts and tiles as one string, whatever order the keys came in. */
function snapshot(parts: readonly SidebarPart[], tiles: boolean): string {
  const sorted = (_key: string, value: unknown): unknown =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
        )
      : value;
  return JSON.stringify([parts, tiles], sorted);
}

export function createEditChanges(options: EditChangesOptions): EditChanges {
  const { current, facts, save, showNotice, say, focus } = options;
  /** What each change replaced, newest last. */
  const history: Step[] = [];

  function undo(step: Step | undefined): void {
    const project = current();
    if (!step || project?.id !== step.projectId) return;
    // A change made since (another window, the assistant) would be lost.
    if (
      step.after !== undefined &&
      snapshot(sidebarParts(project), project.sidebar?.tiles ?? false) !==
        step.after
    ) {
      showNotice('The sidebar changed since, so this can’t be undone.');
      return;
    }
    const at = history.indexOf(step);
    if (at >= 0) history.splice(at, 1);
    save(project, { parts: [...step.parts], tiles: step.tiles });
    say('Undone.');
  }

  function apply(
    project: Project,
    changes: Partial<SidebarSettings>,
    summary: string,
    focusKey?: string,
  ): void {
    const step: Step = {
      projectId: project.id,
      parts: [...sidebarParts(project)],
      tiles: project.sidebar?.tiles ?? false,
    };
    history.push(step);
    if (history.length > MAX_STEPS) history.shift();
    save(project, changes);
    step.after = snapshot(
      changes.parts ?? sidebarParts(project),
      changes.tiles ?? project.sidebar?.tiles ?? false,
    );
    say(summary);
    showNotice(summary, { label: 'Undo', run: () => undo(step) });
    if (focusKey) focus(focusKey);
  }

  return {
    apply,
    change(project, request, focusKey) {
      const result = changeParts(
        sidebarParts(project),
        request,
        facts(project),
      );
      if ('error' in result) {
        showNotice(result.error);
        return false;
      }
      apply(project, { parts: result.parts }, result.summary, focusKey);
      return true;
    },
    undoLast: () => undo(history.at(-1)),
    clear: () => void (history.length = 0),
  };
}
