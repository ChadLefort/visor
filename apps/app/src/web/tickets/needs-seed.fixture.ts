import type { QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { needsRevision } from '@visor/shared/needs-you/needs-you-rows';
import type { NeedRow, Needs } from '@visor/shared/needs-you/needs-you-rows';
import { priorityItems } from '@visor/shared/needs-you/priority';

import { NEEDS_KEY } from '~/web/data/query-keys';

const agentRow = (item: Dashboard['tickets'][number]): NeedRow => ({
  id: item.key,
  kind: 'other',
  title: item.summary,
  detail: '',
  actions: [],
  source: { kind: 'item', item },
});

export const seedAgentNeeds = (client: QueryClient, dashboard: Dashboard) => {
  const answer: Needs = {
    rows: priorityItems(dashboard).waiting.map(agentRow),
    dismissed: [],
    stale: [],
    loading: false,
    revision: needsRevision(dashboard, [], Date.now()),
  };

  client.setQueryDefaults(NEEDS_KEY, { initialData: answer, staleTime: Infinity });
};
