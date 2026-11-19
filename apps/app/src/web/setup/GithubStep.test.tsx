/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';
import type { ToolCheck } from '@visor/shared/setup';

import { SESSION_KEY } from '@/web/data/query-keys';
import { jiraBackend } from '@/web/jira/jira-backend.fixture';
import { SETTINGS_KEY } from '@/web/settings/data';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { SetupPage } from './SetupPage';

const owner = { id: 'fixture', name: 'Fixture', username: 'fixture' };

// Setup run again from Settings, so the GitHub step is a click away, with gh signed in or not.
const open = async (signedIn: boolean) => {
  const backend = jiraBackend({ jiraBoard: DEFAULT_JIRA_BOARD, setupRerun: true });
  const gh: ToolCheck = { tool: 'gh', installed: true, signedIn };
  let checks = 0;

  const handleRequest = async (request: Request) => {
    if (new URL(request.url).pathname !== '/api/setup/tools') return backend.handleRequest(request);

    checks += 1;

    return Response.json([{ tool: 'git', installed: true }, gh]);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  queryClient.setQueryData(SESSION_KEY, { authenticated: true, requiresAuth: true, owner });
  queryClient.setQueryData(SETTINGS_KEY, await backend.settings.snapshot());

  const view = await renderWebComponent(<SetupPage />, {
    dashboard: null,
    queryClient,
    handleRequest,
  });

  const title = () => document.querySelector('#setup-title')?.textContent;
  const next = () => view.user.click(screen.getByRole('button', { name: 'Continue' }));

  await view.user.click(await screen.findByRole('button', { name: /GitHub/ }));
  await waitFor(() => expect(title()).toBe('Connect GitHub'));

  return { ...view, ...backend, title, next, checks: () => checks };
};

test('without a gh sign-in, the step says so and Continue moves on', async () => {
  const setup = await open(false);

  await screen.findByText("GitHub CLI isn't signed in");
  expect(screen.queryByRole('radiogroup')).toBeNull();

  const before = setup.checks();

  await setup.user.click(screen.getByRole('button', { name: 'Check again' }));
  await waitFor(() => expect(setup.checks()).toBe(before + 1));

  await setup.next();
  await waitFor(() => expect(setup.title()).toBe('Install skills'));
  expect((await setup.settings.snapshot()).settings.githubRepositories).toBeUndefined();
});

test('signed in, whose repositories show is saved with the step', async () => {
  const setup = await open(true);

  const all = await screen.findByRole<HTMLInputElement>('radio', { name: 'All' });

  expect(all.checked).toBe(true);
  await setup.user.click(screen.getByRole('radio', { name: 'Only mine' }));
  await setup.next();
  await waitFor(() => expect(setup.title()).toBe('Install skills'));
  expect((await setup.settings.snapshot()).settings.githubRepositories).toBe('mine');

  // Back to All leaves the setting unset.
  await setup.user.click(screen.getByRole('button', { name: /GitHub/ }));
  await setup.user.click(await screen.findByRole('radio', { name: 'All' }));
  await setup.next();
  await waitFor(() => expect(setup.title()).toBe('Install skills'));
  expect((await setup.settings.snapshot()).settings.githubRepositories).toBeUndefined();
});
