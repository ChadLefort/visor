import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { DEFAULT_USAGE_RANGE } from '@visor/shared/models/usage-history';
import type { UsageHistory, UsageSpend } from '@visor/shared/models/usage-history';
import { renderToStaticMarkup } from 'react-dom/server';

import { usageHistoryQuery, usageQuery } from './usage-query';
import { UsageView } from './UsageView';

const snapshot = (
  providerId: NonNullable<ProviderUsageSnapshot['family']>,
  label: ProviderUsageAccount['label'],
  percentage: number,
): ProviderUsageSnapshot =>
  providerUsageSnapshot({
    state: 'ready',
    providerId,
    family: providerId,
    label: 'Provider account limits',
    observedAt: '2026-12-18T12:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
    account: {
      label,
      credentialSource: 'pi-oauth',
      status: 'success',
      observedAt: '2026-12-18T12:00:00.000Z',
      cacheAgeMs: 0,
      stale: false,
      limits: [
        {
          label: 'Weekly limit',
          kind: 'window',
          percentage,
          percentageMeaning: 'used',
          resetLabel: null,
          resetAt: null,
        },
      ],
    },
  });

const spend = (cost: number, previousCost = 0): UsageSpend => ({
  cost,
  outsideCost: 0,
  previousCost,
  tokens: { input: 1000, output: 500, cacheRead: 8500, cacheWrite: 0 },
  cacheHitPercent: 89,
  conversations: 3,
});

const history: UsageHistory = {
  range: DEFAULT_USAGE_RANGE,
  days: ['2026-12-17', '2026-12-18'],
  totals: spend(12, 10),
  providers: [
    { provider: 'openai-codex', label: 'Codex', spend: spend(9), dailyCost: [4, 5] },
    { provider: 'ollama', label: 'ollama', spend: spend(3), dailyCost: [1, 2] },
  ],
  series: [
    { provider: 'openai-codex', name: 'Codex', outside: false, dailyCost: [4, 5] },
    { provider: 'ollama', name: 'ollama', outside: false, dailyCost: [1, 2] },
  ],
};

const render = async (limits: ProviderUsageSnapshot[], spent: UsageHistory) => {
  const client = new QueryClient();

  client.setQueryData(usageQuery.queryKey, limits);
  client.setQueryData(usageHistoryQuery(DEFAULT_USAGE_RANGE).queryKey, spent);

  const root = createRootRoute({ component: Outlet });
  const usage = createRoute({ getParentRoute: () => root, path: '/usage', component: UsageView });

  const router = createRouter({
    routeTree: root.addChildren([usage]),
    history: createMemoryHistory({ initialEntries: ['/usage'] }),
  });

  await router.load();

  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

const textOf = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();

const cards = (html: string) =>
  [...html.matchAll(/<li class="usage-card"[^>]*>(.*?)<\/li>/gs)].map(([, card]) =>
    textOf(card ?? ''),
  );

it('shows the spend first, then a card per provider, the busiest first and limits-only last', async () => {
  const html = await render(
    [snapshot('anthropic', 'Anthropic', 40), snapshot('openai-codex', 'Codex', 23)],
    history,
  );

  expect(textOf(html)).toContain('Spend $12.00 +20% on the 30 days before');

  expect(cards(html).map((card) => card.split(' ')[0])).toEqual(['Codex', 'ollama', 'Anthropic']);
  expect(cards(html)[0]).toContain('$9.00 10K tokens · 30 days');
  expect(html).toContain('href="/usage/openai-codex"');
});

it('says how much was spent outside Visor in place of a change it cannot compare', async () => {
  const html = await render([], {
    ...history,
    totals: { ...spend(32, 10), outsideCost: 20 },
    series: [
      ...history.series,
      { provider: 'openai-codex', name: 'Codex outside Visor', outside: true, dailyCost: [0, 20] },
    ],
  });

  expect(textOf(html)).toContain('Spend $32.00 $20.00 outside Visor');
  expect(textOf(html)).not.toContain('days before');
  expect(textOf(html)).toContain('Codex ollama Codex outside Visor');
});

it("gives a provider with limits but no spend its limits alone, never a $0.00 it didn't spend", async () => {
  const [anthropic] = cards(await render([snapshot('anthropic', 'Anthropic', 40)], history)).slice(
    -1,
  );

  expect(anthropic).toContain('Weekly');
  expect(anthropic).not.toContain('tokens');
});

it('leaves out accounts nobody signed in to', async () => {
  const html = await render(
    [
      providerUsageSnapshot({
        state: 'unavailable',
        reason: 'account-not-configured',
        providerId: 'anthropic',
        family: 'anthropic',
        label: 'Provider account limits',
        account: null,
        observedAt: null,
        cacheAgeMs: null,
        stale: false,
      }),
    ],
    { ...history, providers: [] },
  );

  expect(cards(html)).toEqual([]);
});
