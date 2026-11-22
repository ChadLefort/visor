import { QueryClient } from '@tanstack/react-query';
import type { ModelCatalog } from '@visor/shared/conversation';
import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';

import { modelCatalogKey } from '@/web/data/query-keys';
import { dashboard } from '@/web/local-tasks/test-fixtures';

/**
 * A cron saved on GPT-6 Luna after OpenAI turned it down, or, if `missing`, on a model whose
 * provider isn't signed in here.
 */
export const cronModelFixture = (missing: boolean) => {
  const catalog: ModelCatalog = {
    models: [
      {
        provider: 'anthropic',
        id: 'claude-opus-5-5',
        name: 'Claude Opus 5.5',
        contextWindow: 1_000_000,
        thinkingLevels: ['off', 'high'],
      },
      {
        provider: 'openai-codex',
        id: 'gpt-6-luna',
        name: 'GPT-6 Luna',
        contextWindow: 272_000,
        thinkingLevels: ['off', 'high'],
        fast: true,
      },
    ],
    runnable: ['anthropic/claude-opus-5-5', 'openai-codex/gpt-6-luna'],
    availability: 'available',
    workspace: { path: null, branch: null },
  };

  const cron: Cron = {
    id: 'cron-fixture',
    revision: 1,
    name: 'Morning brief',
    prompt: 'Summarize the day.',
    schedule: { kind: 'interval', every: 24, unit: 'hours' },
    timeZone: 'UTC',
    summary: 'Every 24 hours',
    enabled: true,
    model: missing
      ? { provider: 'google', modelId: 'gemini-3.1-pro', thinkingLevel: 'high' }
      : { provider: 'openai-codex', modelId: 'gpt-6-luna', thinkingLevel: 'high' },
    createdAt: '2026-11-01T08:00:00.000Z',
    updatedAt: '2026-11-01T08:00:00.000Z',
    runs: [],
  };

  const data: Dashboard = {
    ...dashboard,
    crons: [cron],
    modelAvailability: {
      marks: missing
        ? []
        : [
            {
              provider: 'openai-codex',
              modelId: 'gpt-6-luna',
              kind: 'refused',
              reason: 'OpenAI refused it (subscription)',
              since: '2026-11-09T08:00:00.000Z',
            },
          ],
      fallbacks: [],
    },
  };

  // Nothing fetches: the cache holds all the editor shows.
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  client.setQueryData(modelCatalogKey('available'), catalog);

  return { cron, data, client };
};
