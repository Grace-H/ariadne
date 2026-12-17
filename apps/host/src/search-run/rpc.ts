import { ConversationSearch } from '../conversations/search.ts';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { searchFactsOf } from './facts.ts';
import { runSearch } from './run.ts';
import { sortDatesOf } from './sort.ts';
import { searchSources, type SearchStores } from './sources.ts';

/**
 * `search.run`: one search over pages, tasks, chats, runs, mail, events and
 * sites, which the search window asks once per keystroke.
 */
export function searchRunFeature(
  { db, workspace: { pages, tasks } }: Pick<HostContext, 'db' | 'workspace'>,
  stores: Pick<SearchStores, 'runs' | 'mail' | 'calendars' | 'sites'>,
): HostFeature<'search.run'> {
  // It only reads the index: its own copy answers as the feature's does.
  const sources = searchSources({
    pages,
    tasks,
    conversations: new ConversationSearch(db),
    ...stores,
  });
  const dates = sortDatesOf(db);
  const facts = searchFactsOf(db);
  return {
    agentTools: { searchFacts: facts },
    handlers: {
      'search.run': (params) => runSearch(sources, params, dates, facts),
    },
  };
}
