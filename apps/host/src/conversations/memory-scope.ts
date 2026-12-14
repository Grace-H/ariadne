import type { MemoryScope, MemorySuggestion } from '@ariadne/contracts';
import { RpcError } from '../rpc.ts';

/**
 * Where a fact a reply suggested goes when the user saves it: the project's
 * Memory page or their own. `scope` is what the user chose, `suggestion`
 * what the reply said and where. A chat outside projects, and a suggestion that never
 * asked where (made before projects kept a memory), keep to the user's own
 * page. A project the user chose, or the reply suggested, that can't take
 * it (the chat left it, or it is archived) is refused rather than turned
 * into the user's own page: nothing is written, and the user picks again.
 */
export function memoryScope(
  {
    projectId,
    scope,
    suggestion,
  }: {
    projectId: string | null;
    scope: MemoryScope | undefined;
    suggestion: Pick<MemorySuggestion, 'scope' | 'projectId'>;
  },
  projectTakes: boolean,
): MemoryScope {
  const where = scope ?? suggestion.scope ?? 'everywhere';
  if (where !== 'project') return 'everywhere';
  const left =
    projectId === null ||
    (suggestion.projectId !== undefined && suggestion.projectId !== projectId);
  if (left)
    throw new RpcError(
      'bad_request',
      'This chat is no longer in the project this was suggested in. Choose Everywhere to save it to your own memory.',
    );
  if (!projectTakes)
    throw new RpcError(
      'bad_request',
      'This project is archived, so it takes no new memory. Choose Everywhere to save it to your own memory.',
    );
  return 'project';
}

/** A fact a reply suggested, as stored: asked of the user, and with its project. */
export function suggestionIn(
  fact: Pick<MemorySuggestion, 'text' | 'scope'>,
  projectId: string | null,
): MemorySuggestion {
  return {
    ...fact,
    ...(fact.scope && projectId ? { projectId } : {}),
    status: 'suggested',
  };
}
