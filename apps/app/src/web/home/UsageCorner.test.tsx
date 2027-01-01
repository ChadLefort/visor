/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { fireEvent, screen } from '@testing-library/react';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { testQueryClient } from '@visor/testing/render.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';
import { usageQuery } from '~/web/usage/usage-query';

import { UsageCorner } from './UsageCorner';

type Family = NonNullable<ProviderUsageSnapshot['family']>;

const OBSERVED = '2026-10-16T12:00:00.000Z';

const reading = (family: Family, label: ProviderUsageAccount['label'], weekly: number) =>
  providerUsageSnapshot({
    state: 'ready',
    providerId: family,
    family,
    observedAt: OBSERVED,
    stale: false,
    account: {
      label,
      status: 'success',
      observedAt: OBSERVED,
      stale: false,
      limits: [
        {
          label: 'Weekly limit',
          kind: 'window',
          windowMinutes: 10_080,
          percentage: weekly,
          resetAt: new Date('2026-10-20T09:00').toISOString(),
        },
      ],
    },
  });

const signedOut = providerUsageSnapshot({
  state: 'unavailable',
  reason: 'account-not-configured',
  providerId: 'anthropic',
  family: 'anthropic',
  account: null,
  observedAt: null,
  stale: false,
});

const open = async (providers?: ProviderUsageSnapshot[]) => {
  const queryClient = testQueryClient();

  if (providers) queryClient.setQueryData(usageQuery.queryKey, providers);

  await renderWebComponent(<UsageCorner corner="top-right" />, {
    queryClient,
    handleRequest: () => new Promise<Response>(() => {}),
  });
};

test('one provider shows its limit in the ring, in whole percents', async () => {
  await open([reading('anthropic', 'Anthropic', 86.6)]);

  const ring = screen.getByRole('button', { name: 'Usage: Anthropic Weekly 86.6% used' });

  expect(ring.textContent).toBe('87');
});

test('more providers get a ring each, three at most and fullest first, without a number', async () => {
  await open([
    reading('openai-codex', 'Codex', 23),
    reading('anthropic', 'Anthropic', 86.6),
    reading('github-copilot', 'GitHub Copilot', 40),
    reading('xai', 'xAI', 5),
  ]);

  const ring = screen.getByRole('button', { name: /^Usage: Anthropic Weekly 86.6% used, / });

  expect(ring.textContent).toBe('');
  expect(
    [...ring.querySelectorAll<HTMLElement>('[style]')].map((element) => element.style.color),
  ).toEqual(['var(--yellow)', 'var(--purple)', 'var(--green)']);
});

test("the popover lists each provider's tightest limit, fullest first, and opens Usage", async () => {
  await open([reading('openai-codex', 'Codex', 23), reading('anthropic', 'Anthropic', 87)]);

  fireEvent.click(screen.getByRole('button', { name: /^Usage:/ }));

  const providers = (await screen.findAllByRole('heading', { level: 3 })).map(
    (heading) => heading.textContent,
  );

  expect(providers).toEqual(['Anthropic', 'Codex']);
  expect(screen.getAllByRole('region', { name: 'Usage windows' })[0]?.textContent).toContain('87%');
  expect(screen.getByRole('link', { name: 'Open Usage' }).getAttribute('href')).toBe('/usage');
});

test('with no provider signed in, it says so and links to the sign-in settings', async () => {
  await open([signedOut]);

  const ring = screen.getByRole('button', { name: 'Usage' });

  expect(ring.textContent).toBe('');

  fireEvent.click(ring);

  expect(await screen.findByText(/No model account is signed in/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Sign in under Providers' }).getAttribute('href')).toBe(
    '/settings/providers',
  );
});

test('while usage loads, the popover shows bones', async () => {
  await open();

  fireEvent.click(screen.getByRole('button', { name: 'Usage' }));

  expect(await screen.findByRole('status', { name: 'Reading usage' })).toBeDefined();
});
