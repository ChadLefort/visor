import { QueryClient } from '@tanstack/react-query';
import type { ModelCatalog } from '@visor/shared/chats/conversation';
import type { Cron } from '@visor/shared/crons/crons';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { modelCatalogKey } from '~/web/data/query-keys';

import { cronFixture } from './sidebar-conversations.fixture';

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
    ...cronFixture,
    name: 'Morning brief',
    model: missing
      ? { provider: 'google', modelId: 'gemini-3.1-pro', thinkingLevel: 'high' }
      : { provider: 'openai-codex', modelId: 'gpt-6-luna', thinkingLevel: 'high' },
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

  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  client.setQueryData(modelCatalogKey('available'), catalog);

  return { cron, data, client };
};
