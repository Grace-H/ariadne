import type { ProjectKind, RpcInput } from '@ariadne/contracts';

/** Where the project's code comes from. */
export type CodeChoice = 'clone' | 'link' | 'none';

/** What the New project walk-through has been told so far. */
export interface Answers {
  name: string;
  icon: string;
  kind: ProjectKind;
  code: CodeChoice;
  /** Folders to link, for `code: 'link'`. */
  folders: string[];
  /** The identity it works as; '' for the default. */
  identityId: string;
  /** The project whose Instructions it starts from; '' for blank. */
  instructionsFrom: string;
}

export type StepId = 'name' | 'code' | 'identity' | 'instructions';

/**
 * The steps in order: the identity step only when there is a choice to make
 * (more than one identity), and the instructions step only when another
 * project could lend its instructions.
 */
export function stepsFor(options: {
  identities: boolean;
  otherProjects: boolean;
}): StepId[] {
  return [
    'name',
    'code',
    ...(options.identities ? (['identity'] as const) : []),
    ...(options.otherProjects ? (['instructions'] as const) : []),
  ];
}

/** Whether `answers` can go to Create project. */
export function canCreate(answers: Answers): boolean {
  return answers.name.trim() !== '';
}

/** The `projects.create` call for `answers`. */
export function createParams(answers: Answers): RpcInput<'projects.create'> {
  return {
    name: answers.name.trim(),
    icon: answers.icon,
    kind: answers.kind,
    folders: answers.code === 'link' ? answers.folders : [],
    ...(answers.identityId ? { identityId: answers.identityId } : {}),
    ...(answers.instructionsFrom
      ? { instructionsFrom: answers.instructionsFrom }
      : {}),
  };
}
