/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { Outlet } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';

import { createGithubPanel } from '~/server/github/panel';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { PULL_READY_PATH, pullReadyClient, pullReadyRoutes } from './PullReady.fixture';
import { GITHUB_KEYS } from './queries';

const PATCH = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n';

const PULL_API = '/api/github/pulls/fixture/ready/1';

const githubPanel = () => {
  let reads = 0;
  let writes = 0;
  let title = 'Original pull title';
  let head = 'a'.repeat(40);
  let updatedAt = '2026-11-01T12:00:00Z';
  let held: Promise<void> | undefined;
  const asked: string[] = [];
  let resolved = false;

  const panel = createGithubPanel(async (args) => {
    if (args[0] === 'pr' && args[1] === 'comment') {
      writes += 1;

      return '';
    }

    if (args.some((arg) => arg.startsWith('query=mutation'))) {
      writes += 1;
      resolved = args.some((arg) => arg.includes(' resolveReviewThread('));

      return '{}';
    }

    if (args.includes('id=PRRT_outdated')) {
      return JSON.stringify({
        data: {
          node: {
            isResolved: resolved,
            viewerCanResolve: true,
            viewerCanUnresolve: true,
            pullRequest: { number: 1, repository: { nameWithOwner: 'fixture/ready' } },
          },
        },
      });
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
            headRefOid: head,
            updatedAt,
            comments: { nodes: [] },
            reviewThreads: {
              nodes: [
                {
                  id: 'PRRT_outdated',
                  path: 'src/table.tsx',
                  originalLine: 93,
                  diffSide: 'RIGHT',
                  isOutdated: true,
                  isResolved: resolved,
                  viewerCanResolve: !resolved,
                  viewerCanUnresolve: resolved,
                  comments: {
                    nodes: [
                      {
                        author: { login: 'reviewer' },
                        body: 'Safe to leave off if it is empty.',
                        createdAt: '2026-11-01T12:30:00Z',
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    });
  });

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith(PULL_API)) asked.push(path.slice(PULL_API.length));

    await held;

    if (path === '/api/github/pulls/fixture/ready/1') {
      return Response.json(
        await panel.readPull('fixture/ready', 1, undefined, {
          fresh: url.searchParams.get('fresh') === '1',
        }),
      );
    }

    if (path === '/api/github/pulls/fixture/ready/1/threads/resolve') {
      const { thread } = (await request.json()) as { thread: string };

      await panel.resolveThread('fixture/ready', 1, thread);

      return Response.json({ ok: true });
    }

    if (path === '/api/github/pulls/fixture/ready/1/threads/unresolve') {
      const { thread } = (await request.json()) as { thread: string };

      await panel.unresolveThread('fixture/ready', 1, thread);

      return Response.json({ ok: true });
    }

    if (path.endsWith('/diff')) return Response.json({ patch: PATCH });

    if (path.endsWith('/viewed')) return Response.json({ paths: [] });

    if (path.startsWith('/api/')) return Response.json({ error: 'Fixture only' }, { status: 404 });

    return undefined;
  };

  return {
    handleRequest,
    reads: () => reads,
    writes: () => writes,
    asked,
    comment: () => panel.comment('fixture/ready', 1, 'Looks good.'),
    hold: (until: Promise<void>) => {
      held = until;
    },
    update: () => {
      title = 'Refreshed pull title';
      updatedAt = '2026-11-01T13:00:00Z';
    },
    push: () => {
      title = 'Pushed pull title';
      head = 'b'.repeat(40);
    },
  };
};

it('the header copies the pull request number and link', async () => {
  const github = githubPanel();

  const { user } = await renderWebComponent(<Outlet />, {
    dashboard: null,
    queryClient: pullReadyClient(),
    route: PULL_READY_PATH,
    routes: pullReadyRoutes,
    handleRequest: github.handleRequest,
  });

  await user.click(await screen.findByRole('button', { name: 'Copy pull request number' }));
  await screen.findByRole('button', { name: 'Copied' });
  expect(await navigator.clipboard.readText()).toBe('#1');

  await user.click(screen.getByRole('button', { name: 'Copy pull request link' }));
  await waitFor(async () =>
    expect(await navigator.clipboard.readText()).toBe('/external-github-fixture'),
  );
});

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
  await waitFor(() =>
    expect(queryClient.getQueryState(['github', 'pull', 'fixture/ready', 1])?.isInvalidated).toBe(
      true,
    ),
  );
  expect(github.reads()).toBe(2);
  expect(github.writes()).toBe(0);
});

it('an outdated review thread resolves from the conversation', async () => {
  const github = githubPanel();

  const { user } = await renderWebComponent(<Outlet />, {
    dashboard: null,
    queryClient: pullReadyClient(),
    route: PULL_READY_PATH,
    routes: pullReadyRoutes,
    handleRequest: github.handleRequest,
  });

  const thread = (await screen.findByText('src/table.tsx:93')).closest('article');

  if (!thread) throw new Error('The thread card is missing.');

  expect(within(thread).getByText('Outdated')).toBeTruthy();
  await user.click(within(thread).getByRole('button', { name: 'Resolve' }));

  await within(thread).findByText('Resolved');
  expect(within(thread).queryByRole('button', { name: 'Resolve' })).toBeNull();
  await waitFor(() => expect(github.writes()).toBe(1));

  await user.click(await within(thread).findByRole('button', { name: 'Unresolve' }));

  await within(thread).findByRole('button', { name: 'Resolve' });
  expect(within(thread).queryByText('Resolved')).toBeNull();
  await waitFor(() => expect(github.writes()).toBe(2));
});

it('asks for the pull request, its diff and the viewed files at once', async () => {
  const github = githubPanel();
  const answers = Promise.withResolvers<void>();

  github.hold(answers.promise);

  const opened = renderWebComponent(<Outlet />, {
    dashboard: null,
    queryClient: pullReadyClient(),
    route: PULL_READY_PATH,
    routes: pullReadyRoutes,
    handleRequest: github.handleRequest,
  });

  await waitFor(() => expect(github.asked.toSorted()).toEqual(['', '/diff', '/viewed']));
  answers.resolve();
  await opened;
  await screen.findByRole('heading', { name: /Original pull title/ });
});

it('reads the diff again for a push or a refresh, not for a comment', async () => {
  const github = githubPanel();
  const queryClient = pullReadyClient();
  const diffs = () => github.asked.filter((path) => path === '/diff').length;

  const { user } = await renderWebComponent(<Outlet />, {
    dashboard: null,
    queryClient,
    route: PULL_READY_PATH,
    routes: pullReadyRoutes,
    handleRequest: github.handleRequest,
  });

  const again = async () => {
    await github.comment();
    await act(() => queryClient.invalidateQueries({ queryKey: GITHUB_KEYS.pull }));
  };

  await screen.findByRole('heading', { name: /Original pull title/ });
  await waitFor(() => expect(queryClient.isFetching({ queryKey: GITHUB_KEYS.diff })).toBe(0));

  const first = diffs();

  github.update();
  await again();
  await screen.findByRole('heading', { name: /Refreshed pull title/ });
  await waitFor(() => expect(queryClient.isFetching({ queryKey: GITHUB_KEYS.diff })).toBe(0));
  expect(diffs()).toBe(first);

  github.push();
  await again();
  await screen.findByRole('heading', { name: /Pushed pull title/ });
  await waitFor(() => expect(diffs()).toBe(first + 1));

  const [refresh] = screen.getAllByRole('button', { name: 'Refresh pull request' });

  await user.click(refresh);

  await waitFor(() => expect(diffs()).toBe(first + 2));
});
