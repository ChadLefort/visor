/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { Outlet } from '@tanstack/react-router';
import { act, screen, waitFor } from '@testing-library/react';

import { createGithubPanel } from '@/server/github/panel';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { PULL_READY_PATH, pullReadyClient, pullReadyRoutes } from './PullReady.fixture';

// GitHub through the server's own panel, with a title the test can change.
const githubPanel = () => {
  let reads = 0;
  let writes = 0;
  let title = 'Original pull title';

  const panel = createGithubPanel(async (args) => {
    if (args[0] === 'pr' && args[1] === 'comment') {
      writes += 1;

      return '';
    }

    reads += 1;

    return JSON.stringify({
      data: {
        viewer: { login: 'actual-commenter' },
        repository: {
          squashMergeAllowed: true,
          pullRequest: {
            number: 1,
            repository: { nameWithOwner: 'fixture/ready' },
            title,
            url: '/external-github-fixture',
            author: { login: 'different-pr-author' },
            state: 'OPEN',
            headRefName: 'fixture',
            baseRefName: 'main',
            headRefOid: 'a'.repeat(40),
            updatedAt: '2026-11-01T12:00:00Z',
            comments: { nodes: [] },
          },
        },
      },
    });
  });

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/github/pulls/fixture/ready/1')
      return Response.json(await panel.readPull('fixture/ready', 1));

    if (path.endsWith('/diff')) return Response.json({ patch: '' });

    if (path.startsWith('/api/')) return Response.json({ error: 'Fixture only' }, { status: 404 });

    return undefined;
  };

  return {
    handleRequest,
    reads: () => reads,
    writes: () => writes,
    update: () => {
      title = 'Refreshed pull title';
    },
  };
};

// Quote replies and posting comments type into the CodeMirror composer, so they stay in
// PullPage.browser.ts.
it('the GitHub link opens a new page and refreshes local PR data', async () => {
  const github = githubPanel();
  const queryClient = pullReadyClient();

  await renderWebComponent(<Outlet />, {
    dashboard: null,
    queryClient,
    route: PULL_READY_PATH,
    routes: pullReadyRoutes,
    handleRequest: github.handleRequest,
  });

  await screen.findByRole('heading', { name: /Original pull title/ });

  github.update();

  const link = document.querySelector<HTMLAnchorElement>('.pull-header a[target="_blank"]');

  if (!link) throw new Error('The GitHub link is missing.');

  let navigates = false;

  act(() => {
    navigates = link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });

  expect({ navigates, href: link.getAttribute('href'), target: link.target }).toEqual({
    navigates: true,
    href: '/external-github-fixture',
    target: '_blank',
  });
  await screen.findByRole('heading', { name: /Refreshed pull title/ });
  // Stale but not read again, so the next focus reads what changed on GitHub.
  await waitFor(() =>
    expect(queryClient.getQueryState(['github', 'pull', 'fixture/ready', 1])?.isInvalidated).toBe(
      true,
    ),
  );
  expect(github.reads()).toBe(2);
  expect(github.writes()).toBe(0);
});
