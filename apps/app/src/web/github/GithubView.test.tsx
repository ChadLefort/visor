/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { CliCapability } from '@visor/shared/cli/cli-capabilities';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { pullHistoryBackend } from './pull-history-data.fixture';
import { pullHistoryClient, PullHistoryFixture, pullHistoryRoutes } from './PullHistory.fixture';

const openPage = (route: string, cli: CliCapability[]) =>
  renderWebComponent(<PullHistoryFixture />, {
    route,
    routes: pullHistoryRoutes,
    queryClient: pullHistoryClient(cli),
    handleRequest: pullHistoryBackend().handleRequest,
  });

const tabs = () =>
  [...document.querySelectorAll('.page-tabs .segment')].map((tab) => tab.firstChild?.textContent);

it('shows Deploy only when the app’s visor offers deploys', async () => {
  const page = await openPage('/github/', ['workspaces', 'deploy']);

  await waitFor(() => expect(tabs()).toContain('Deploy'));
  page.unmount();

  await openPage('/github/', ['workspaces']);
  await waitFor(() => expect(tabs()).toContain('Your PRs'));
  expect(tabs()).not.toContain('Deploy');
});

it('a link to Deploy where visor doesn’t deploy opens the pull requests', async () => {
  await openPage('/github/?tab=deploy', []);

  await waitFor(() =>
    expect(screen.getByRole('link', { name: /Your PRs/ }).getAttribute('aria-current')).toBe(
      'page',
    ),
  );
  expect(document.querySelector('.deploy-step')).toBeNull();
});
