/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { ProviderSettings } from './ProviderSettings';

const provider = (id: string, name: string, configured = false) => ({
  id,
  name,
  signIn: name,
  apiKey: false,
  configured,
  ...(configured ? { signOut: true } : {}),
});

const codexUsage: ProviderUsageSnapshot = {
  state: 'ready',
  providerId: 'openai-codex',
  family: 'openai-codex',
  label: 'Provider account limits',
  observedAt: '2026-11-20T00:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  account: {
    label: 'Codex',
    credentialSource: 'pi',
    status: 'success',
    observedAt: '2026-11-20T00:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
    limits: [
      {
        label: 'Weekly limit',
        percentage: 42,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
      },
    ],
  },
};

test('Settings lists every provider without usage, and signs out of one', async () => {
  const signedOut: unknown[] = [];

  const view = await renderWebComponent(<ProviderSettings />, {
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/setup/models')
        return Response.json({
          providers: [
            provider('claude-code', 'Claude Code'),
            provider('openai-codex', 'Codex', true),
            provider('github-copilot', 'GitHub Copilot'),
            provider('xai', 'xAI'),
            { ...provider('fireworks', 'Fireworks'), signIn: undefined, apiKey: true },
          ],
          models: [],
        });

      if (pathname === '/api/usage') return Response.json([codexUsage]);

      if (pathname === '/api/setup/models/logout') {
        signedOut.push(await request.json());

        return Response.json({ ok: true });
      }

      return undefined;
    },
  });

  // No More here: every provider shows.
  await screen.findByText('xAI');
  expect(screen.queryByRole('button', { name: /More providers/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Add a key for Fireworks' })).toBeTruthy();
  // Usage lives on the Usage page, not here.
  expect(screen.queryByText(/% used/)).toBeNull();

  await view.user.click(screen.getByRole('button', { name: 'Sign out of Codex' }));
  await waitFor(() => expect(signedOut).toEqual([{ provider: 'openai-codex' }]));
});
