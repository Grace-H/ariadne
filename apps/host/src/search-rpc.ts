import type { RpcMethodName } from '@ariadne/contracts';
import { AttachmentSearch } from './files/attachment-search.ts';
import type { HostContext, HostFeature } from './host-feature.ts';
import { meaningPlaces } from './search-places.ts';
import { meaningFilter } from './search-scope.ts';

type SearchMethod = Extract<RpcMethodName, `search.${string}`>;

/** PDF attachments, and search by meaning when the host has a model. */
export function searchFeature({
  db,
  dataFolder,
  workspace: { semantic, files },
}: HostContext): HostFeature<SearchMethod> {
  const attachments = new AttachmentSearch(db, files, dataFolder);
  return {
    close: () => {
      attachments.close();
      return Promise.resolve();
    },
    handlers: {
      'search.attachments': (params) => attachments.search(params),
      'search.meaning': async ({ query, limit, ...scope }) =>
        semantic
          ? {
              hits: meaningPlaces(
                db,
                await semantic.search(query, limit, meaningFilter(db, scope)),
              ),
              state: semantic.state,
            }
          : { hits: [], state: 'off' as const },
    },
  };
}
