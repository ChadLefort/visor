import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type ProviderUsageAccount,
  type ProviderUsageSnapshot,
  providerUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { renderToStaticMarkup } from 'react-dom/server';

import { usageQuery } from './usage-query';
import { UsageView } from './UsageView';

type Limit = ProviderUsageAccount['limits'][number];

const limit = (label: string, percentage: number, extra: Partial<Limit> = {}): Limit => ({
  label,
  kind: 'window',
  percentage,
  percentageMeaning: 'used',
  resetLabel: null,
  resetAt: null,
  ...extra,
});

const snapshot = (
  providerId: NonNullable<ProviderUsageSnapshot['family']>,
  label: ProviderUsageAccount['label'],
  limits: Limit[],
): ProviderUsageSnapshot =>
  providerUsageSnapshot({
    state: 'ready',
    providerId,
    family: providerId,
    label: 'Provider account limits',
    observedAt: '2026-10-16T12:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
    account: {
      label,
      credentialSource: 'pi-oauth',
      status: 'success',
      observedAt: '2026-10-16T12:00:00.000Z',
      cacheAgeMs: 0,
      stale: false,
      limits,
    },
  });

// The headline's text, read from the section the page labels for it.
const headline = (providers: ProviderUsageSnapshot[]) => {
  const client = new QueryClient();

  client.setQueryData(usageQuery.queryKey, providers);

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <UsageView />
    </QueryClientProvider>,
  );

  const section = /<section[^>]*aria-label="Limit to watch"[^>]*>(.*?)<\/section>/s.exec(html)?.[1];

  return section
    ?.replaceAll(/<[^>]+>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
};

it("heads the page with the fullest account's ring limit, not a model's own window", () => {
  const text = headline([
    snapshot('claude-code', 'Claude Code', [
      limit('Fable Weekly limit', 95, { kind: 'model', model: 'Fable' }),
      limit('Weekly limit', 50),
    ]),
    snapshot('openai-codex', 'Codex', [limit('Weekly limit', 60)]),
  ]);

  expect(text).toContain('Codex');
  expect(text).toContain('60%');
});

it('heads the page with extra usage on an account billed by it', () => {
  const text = headline([
    snapshot('anthropic', 'Anthropic', [
      limit('5-hour limit', 70),
      limit('Extra usage', 24, {
        kind: 'extra',
        amount: { used: 120, limit: 500, unit: 'currency', currency: 'USD' },
      }),
    ]),
  ]);

  expect(text).toContain('Extra usage');
  expect(text).toContain('24%');
});
