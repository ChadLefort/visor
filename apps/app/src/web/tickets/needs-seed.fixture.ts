import type { QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { type NeedRow, type Needs, needsRevision } from '@visor/shared/needs-you-rows';
import { priorityItems } from '@visor/shared/priority';

import { NEEDS_KEY } from '@/web/data/query-keys';

// Only what the page reads back from a row: what it's about. The words are the server's to test.
const agentRow = (item: Dashboard['tickets'][number]): NeedRow => ({
  id: item.key,
  kind: 'other',
  title: item.summary,
  detail: '',
  actions: [],
  source: { kind: 'item', item },
});

/**
 * Answers every Needs you read in a fixture page with the dashboard's agents that wait on the owner,
 * for a page that shows rows without a backend to ask. Handoffs and linked instances need one.
 */
export const seedAgentNeeds = (client: QueryClient, dashboard: Dashboard) => {
  const answer: Needs = {
    rows: priorityItems(dashboard).waiting.map(agentRow),
    dismissed: [],
    stale: [],
    loading: false,
    revision: needsRevision(dashboard, [], Date.now()),
  };

  // Kept, so the page never asks a backend it doesn't have.
  client.setQueryDefaults(NEEDS_KEY, { initialData: answer, staleTime: Infinity });
};
