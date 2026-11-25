import type { QueryClient } from '@tanstack/react-query';
import { STATIC_USAGE_PROVIDERS } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import type { GithubPull } from '@visor/shared/github';

const pull = (
  repository: string,
  fields: Pick<GithubPull, 'number' | 'title' | 'branch'> & Partial<GithubPull>,
): GithubPull => ({
  repository,
  url: `https://github.com/${repository}/pull/${fields.number}`,
  author: 'owner',
  draft: false,
  state: 'open',
  base: 'main',
  additions: 120,
  deletions: 14,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-11-05T15:00:00Z',
  stage: 'approved',
  statusLabel: 'Approved',
  ...fields,
});

const limit = (label: string, percentage: number, kind: UsageLimit['kind'] = 'window') => ({
  label,
  kind,
  percentage,
  resetAt: '11-07 3:00 PM',
});

const usage: ProviderResult[] = [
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

/** Fills Home's reads with made-up data, and keeps them from reading anything real. */
export const seedHome = (client: QueryClient) => {
  for (const key of [['home'], ['ai-usage']])
    client.setQueryDefaults(key, { enabled: false, staleTime: Infinity });

  // No running Visor, so the TUI lists the accounts it reads itself.
  client.setQueryData(['ai-usage', 'visor'], null);
  // Pi's signed-in providers, which list beside visor's own readers.
  client.setQueryData(['ai-usage', 'signed-in'], ['openai-codex', 'github-copilot']);

  for (const result of usage) client.setQueryData(['ai-usage', result.id], result);

  const repo = 'owner/visor';

  client.setQueryData(['home', 'pulls', 'checkout'], {
    login: '',
    authored: [
      pull(repo, { number: 88, title: 'Read one usage account per provider', branch: 'usage' }),
    ],
    reviewing: [
      pull(repo, {
        number: 91,
        title: 'Rail and pane',
        branch: 'rail-and-pane',
        author: 'sam',
        review: 'required',
      }),
    ],
  });
  client.setQueryData(
    ['home', 'worktrees'],
    [
      {
        workspace: '/Users/owner/development/visor.worktrees/rail-and-pane',
        running: true,
        services: [{ service: 'astro', port: 4321, origin: 'http://127.0.0.1:4321' }],
      },
    ],
  );
};
