import type { ProjectRepositoryStates } from '@ariadne/contracts';
import { vi } from 'vitest';

/**
 * The window's repositories as on disk, for tests: a test tells what the
 * host says with `tell`, and reads what a view asked with the mocks.
 */
export function fakeRepositoryStates() {
  const known = new Map<string, ProjectRepositoryStates>();
  const listeners = new Set<(state: ProjectRepositoryStates) => void>();
  const setSetup = vi.fn(() => Promise.resolve());
  const runSetup = vi.fn(() =>
    Promise.resolve({ command: 'x', ok: true, output: '' }),
  );
  return {
    tell(state: ProjectRepositoryStates) {
      known.set(state.projectId, state);
      for (const listener of listeners) listener(state);
    },
    setSetup,
    runSetup,
    get: (id: string) => known.get(id),
    load: vi.fn(() => Promise.resolve()),
    onChange(listener: (state: ProjectRepositoryStates) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
