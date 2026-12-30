/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type {
  CopilotUsageSources,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { ProviderSettings } from './ProviderSettings';

const provider = (id: string, name: string, configured = false) => ({
  id,
  name,
  signIn: name,
  apiKey: false,
  configured,
  ...(configured ? { signOut: true } : {}),
});

const codexUsage: ProviderUsageSnapshot = providerUsageSnapshot({
  state: 'ready',
  providerId: 'openai-codex',
  family: 'openai-codex',
  observedAt: '2026-11-20T00:00:00.000Z',
  stale: false,
  account: {
    label: 'Codex',
    status: 'success',
    observedAt: '2026-11-20T00:00:00.000Z',
    stale: false,
    accountName: 'me@example.com',
    limits: [
      {
        label: 'Weekly limit',
        kind: 'window',
        percentage: 42,
        resetAt: null,
      },
    ],
  },
});

test('Settings lists connected providers with their accounts, the rest as tiles, and signs out of one', async () => {
  const signedOut: unknown[] = [];

  const view = await renderWebComponent(<ProviderSettings />, {
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/setup/models') {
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
      }

      if (pathname === '/api/usage') return Response.json([codexUsage]);

      if (pathname === '/api/setup/models/logout') {
        signedOut.push(await request.json());

        return Response.json({ ok: true });
      }

      return undefined;
    },
  });

  const connected = await screen.findByRole('region', { name: 'Connected' });

  await within(connected).findByText('ChatGPT plan · me@example.com');

  const add = screen.getByRole('region', { name: 'Add a provider' });

  expect(within(add).getAllByRole('listitem')).toHaveLength(4);
  expect(screen.queryByRole('button', { name: /More providers/ })).toBeNull();
  expect(within(add).getByRole('button', { name: 'Add a key for Fireworks' })).toBeTruthy();

  await view.user.click(within(connected).getByRole('button', { name: 'More for Codex' }));
  await view.user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
  await waitFor(() => expect(signedOut).toEqual([{ provider: 'openai-codex' }]));
});

test("a provider's billing note shows before signing in to it", async () => {
  await renderWebComponent(<ProviderSettings />, {
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/setup/models') {
        return Response.json({ providers: [provider('anthropic', 'Anthropic')], models: [] });
      }

      return pathname === '/api/usage' ? Response.json([]) : undefined;
    },
  });

  const add = await screen.findByRole('region', { name: 'Add a provider' });

  within(add).getByText('Billed at API prices, not against your Claude plan.');
});

test('Claude Code says how it signs in, and is connected once it has', async () => {
  const started: string[] = [];
  let configured = false;

  const { user } = await renderWebComponent(<ProviderSettings />, {
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/setup/models') {
        return Response.json({
          providers: [provider('claude-code', 'Claude Code', configured)],
          models: [],
        });
      }

      if (pathname === '/api/setup/models/login') started.push(pathname);

      return pathname === '/api/usage' ? Response.json([]) : undefined;
    },
  });

  await user.click(await screen.findByRole('button', { name: 'Sign in to Claude Code' }));

  const sheet = await screen.findByRole('dialog');

  within(sheet).getByText('claude auth login');
  await user.click(within(sheet).getByRole('button', { name: 'Check again' }));
  await within(sheet).findByText("Claude Code isn't signed in yet.");

  configured = true;
  await user.click(within(sheet).getByRole('button', { name: 'Check again' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await screen.findByRole('region', { name: 'Connected' });
  expect(started).toEqual([]);
});

const copilotRequests = (start: CopilotUsageSources, chosen: unknown[]) => {
  let sources = start;

  return async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/setup/models') {
      return Response.json({
        providers: [provider('github-copilot', 'GitHub Copilot', true)],
        models: [],
      });
    }

    if (pathname === '/api/usage') return Response.json([]);

    if (pathname === '/api/usage/copilot' && request.method === 'PUT') {
      const choice: { organization: string | null } = await request.json();

      chosen.push(choice);
      sources = { ...sources, ...choice };

      return Response.json({ ok: true });
    }

    if (pathname === '/api/usage/copilot') return Response.json(sources);

    return undefined;
  };
};

test('Copilot’s menu picks whose credits its usage comes from, among the organizations giving the seat', async () => {
  const chosen: unknown[] = [];

  const view = await renderWebComponent(<ProviderSettings />, {
    handleRequest: copilotRequests(
      {
        organization: null,
        github: 'ready',
        organizations: [
          { login: 'acme', readable: true },
          { login: 'other-org', readable: false },
        ],
      },
      chosen,
    ),
  });

  await view.user.click(await screen.findByRole('button', { name: 'More for GitHub Copilot' }));

  const personal = await screen.findByRole('menuitemradio', { name: /Personal/ });
  const acme = await screen.findByRole('menuitemradio', { name: /acme/ });
  const other = screen.getByRole('menuitemradio', { name: /other-org/ });

  expect(personal.getAttribute('aria-checked')).toBe('true');
  expect(acme.textContent).toContain('Uses your GitHub CLI login');
  expect(other.getAttribute('aria-disabled')).toBe('true');
  expect(other.textContent).toContain('owner or billing manager');

  await view.user.click(acme);
  await waitFor(() => expect(chosen).toEqual([{ organization: 'acme' }]));

  await view.user.click(screen.getByRole('button', { name: 'More for GitHub Copilot' }));
  await waitFor(() =>
    expect(screen.getByRole('menuitemradio', { name: /acme/ }).getAttribute('aria-checked')).toBe(
      'true',
    ),
  );
});

test('Copilot’s menu says how to list organizations without a GitHub CLI login, keeping the choice shown', async () => {
  const view = await renderWebComponent(<ProviderSettings />, {
    handleRequest: copilotRequests(
      { organization: 'acme', github: 'signed-out', organizations: [] },
      [],
    ),
  });

  await view.user.click(await screen.findByRole('button', { name: 'More for GitHub Copilot' }));

  const acme = await screen.findByRole('menuitemradio', { name: /acme/ });

  expect(acme.getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('menuitemradio', { name: /Organizations/ }).textContent).toContain(
    'gh auth login',
  );
});
