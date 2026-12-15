import type { Project } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button } from '../dom.ts';
import { createGitHubPicker } from './github-picker.ts';
import type { Step } from './step.ts';

export interface PickerStepOptions {
  api: Pick<AriadneBridge, 'call'>;
  project: Pick<Project, 'id' | 'name'>;
  isOpen(): boolean;
  /** A repository was chosen: its address. */
  pick(url: string): void;
  /** **Back**, or Escape. */
  back(): void;
  /** **Sign in as …**: Settings › Identities. */
  openIdentities(): void;
}

/**
 * **Choose from GitHub…** as a step of the clone dialog (#1200): the
 * account's repositories, with **Back**. Leaving it, by a pick or going
 * back, drops an answer still on its way.
 */
export function createPickerStep(options: PickerStepOptions): {
  step(): Step;
  load(): void;
  dispose(): void;
} {
  const leave = () => {
    picker.dispose();
    options.back();
  };
  const picker = createGitHubPicker({
    ...options,
    pick: (repository) => {
      picker.dispose();
      options.pick(repository.url);
    },
    back: leave,
  });
  const backButton = button('Back', leave);
  // Escape on Back goes back too, not out of the dialog.
  backButton.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    leave();
  });
  return {
    step: () => {
      picker.reset();
      return {
        title: `Choose a repository for ${options.project.name}`,
        body: picker.fields,
        actions: [backButton],
        focus: picker.search,
      };
    },
    load: picker.load,
    dispose: picker.dispose,
  };
}
