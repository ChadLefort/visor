import { expect, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';

import { ClaudeArtifactsProvider } from '~/web/artifacts/ClaudeArtifactCard';
import { activitySnapshot } from '~/web/conversation/activity-data.fixture';

import { EvidencePanel } from './RunDetails';
import { RunHeader } from './RunHeader';

// A container's services answer inside it, where a phone on the network can't reach them.
test.each([
  ['host', true],
  ['container', false],
  ['vm', false],
] as const)('a %s worktree offers its app on a phone: %p', async (mode, offered) => {
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  Object.assign(snapshot.ticket, {
    kind: 'chat',
    workspace: '/repo/change',
    branch: 'change',
    workspaceRuntime: mode,
    services: [{ service: 'App', kind: 'client', origin: 'http://change.app.localhost' }],
    ...(mode === 'container' ? { container: { project: 'change' } } : {}),
  });

  const root = createRootRoute({
    component: () => (
      <>
        <RunHeader ticket={snapshot.ticket} />
        <EvidencePanel snapshot={snapshot} />
      </>
    ),
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(html.includes('Open on phone')).toBe(offered);
});

const renderPanel = async (ticket: object) => {
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  Object.assign(snapshot.ticket, ticket);

  const root = createRootRoute({ component: () => <EvidencePanel snapshot={snapshot} /> });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

test('stage results name their stages, and where the work went back to', async () => {
  const at = '2026-01-01T00:00:00Z';

  const html = await renderPanel({
    kind: 'coding',
    stage: 'stage-k3x9q2ab',
    stages: [
      { id: 'plan', name: 'Plan it' },
      { id: 'stage-k3x9q2ab', name: 'Accessibility review' },
    ],
    results: [
      { stage: 'plan', outcome: 'completed', summary: 'Planned.', recordedAt: at },
      { stage: 'old-step', outcome: 'skipped', summary: 'Removed.', recordedAt: at },
      {
        stage: 'stage-k3x9q2ab',
        outcome: 'returned',
        summary: 'Rework.',
        recordedAt: at,
        returnedTo: 'plan',
      },
    ],
  });

  expect(html).toContain('Plan it');
  expect(html).toContain('Old step');
  expect(html).toContain('Accessibility review → Plan it');
  expect(html).not.toContain('stage-k3x9q2ab');
});

test("a chat's linked tickets open in the app", async () => {
  const html = await renderPanel({
    kind: 'chat',
    linkedTicket: { key: 'TEST-1', summary: 'First' },
    linkedTickets: [{ key: 'TEST-2', summary: 'Second' }],
  });

  expect(html).toContain('href="/jira/TEST-1"');
  expect(html).toContain('href="/jira/TEST-2"');
});

test("a finished part's pull request opens in the app", async () => {
  const html = await renderPanel({
    kind: 'coding',
    stage: 'plan',
    stages: [{ id: 'plan', name: 'Plan it' }],
    results: [
      {
        stage: 'plan',
        outcome: 'returned',
        summary: 'Next part.',
        recordedAt: '2026-01-01T00:00:00Z',
        part: { pullRequest: { number: 7, url: 'https://github.com/example/site/pull/7' } },
      },
    ],
  });

  expect(html).toContain('href="/github/example/site/pull/7"');
  expect(html).not.toContain('href="https://github.com/example/site/pull/7"');
});

test('lists claude.ai artifacts alongside Visor artifacts with a combined count', async () => {
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  snapshot.artifacts = [
    {
      id: 'local-1',
      title: 'Local summary',
      kind: 'markdown',
      versions: [1],
      updatedAt: '2026-01-01T00:00:00Z',
      bytes: 120,
    },
  ];
  snapshot.claudeArtifacts = [
    {
      id: 'cloud_1',
      title: 'Cloud canvas',
      url: 'https://claude.ai/code/artifact/cloud_1',
    },
  ];

  const root = createRootRoute({
    component: () => (
      <ClaudeArtifactsProvider artifacts={snapshot.claudeArtifacts ?? []}>
        <EvidencePanel snapshot={snapshot} />
      </ClaudeArtifactsProvider>
    ),
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(html).toContain('<span class="subtle-count">2</span>');
  expect(html).toContain('Local summary');
  expect(html).toContain('Cloud canvas');
  expect(html).toContain('href="https://claude.ai/code/artifact/cloud_1"');
});
