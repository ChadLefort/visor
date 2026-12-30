import type { QueryClient } from '@tanstack/react-query';
import { STATIC_USAGE_PROVIDERS } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { githubFixture, pullFixture } from '@visor/cli-shared/features/github/client.fixture';

const limit = (label: string, percentage: number, kind: UsageLimit['kind'] = 'window') => ({
  label,
  kind,
  percentage,
  resetAt: new Date('2026-11-07T15:00').toISOString(),
});

export const USAGE: ProviderResult[] = [
  {
    id: 'openai-codex',
    family: 'openai-codex',
    name: 'Codex',
    status: 'success',
    limits: [limit('5-hour limit', 42), limit('Weekly limit', 23)],
  },
  {
    id: 'anthropic-claude-code',
    family: 'anthropic',
    name: 'Claude Code',
    status: 'success',
    limits: [limit('5-hour limit', 18), limit('Weekly limit', 61)],
  },
  {
    id: 'github-copilot',
    family: 'github-copilot',
    name: 'GitHub Copilot',
    status: 'success',
    limits: [limit('Premium requests', 25, 'credits')],
  },
  { ...STATIC_USAGE_PROVIDERS.anthropic, status: 'not-configured', limits: [] },
];

export const { github: GITHUB } = githubFixture({
  mine: [pullFixture(88, 'Read one usage account per provider', { review: 'approved' })],
  reviews: [pullFixture(91, 'Rail and pane', { author: 'glados', review: 'required' })],
});

export const seedHome = (client: QueryClient) => {
  const running = ['worktrees', 'running'];

  client.setQueryDefaults(running, { enabled: false, staleTime: Infinity });
  client.setQueryData(running, [
    {
      workspace: '/Users/owner/development/visor.worktrees/rail-and-pane',
      running: true,
      services: [{ service: 'astro', port: 4321, origin: 'http://127.0.0.1:4321' }],
    },
  ]);
};
