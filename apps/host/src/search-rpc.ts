import type { RpcMethodName } from '@ariadne/contracts';
import type { HostContext, HostFeature } from './host-feature.ts';
import { meaningFilter } from './search-scope.ts';

type SearchMethod = Extract<RpcMethodName, `search.${string}`>;

/** Search by meaning, when the host has a model. */
export function searchFeature({
  db,
  workspace: { semantic },
}: HostContext): HostFeature<SearchMethod> {
  return {
    handlers: {
      'search.meaning': async ({ query, limit, ...scope }) =>
        semantic
          ? {
              hits: await semantic.search(
                query,
                limit,
                meaningFilter(db, scope),
              ),
              state: semantic.state,
            }
          : { hits: [], state: 'off' as const },
    },
  };
}
