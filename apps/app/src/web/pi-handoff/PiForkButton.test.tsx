import { expect, it, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { renderToStaticMarkup } from 'react-dom/server';

import { Conversation } from '~/web/conversation/Conversation';

import { nextFork } from './attempt';

it('mounts one visible Fork icon in the Conversation header, not Composer or Statusline', () => {
  const data: ConversationSnapshot = {
    ticket: {
      key: 'PROJ-42',
      summary: 'Fixture',
      description: 'Fixture',
      conversationId: 'main',
      source: 'jira',
      kind: 'coding',
      mode: 'manual',
      status: 'stopped',
      stage: 'research',
      stages: [],
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
      results: [],
    },
    agent: {
      model: {
        provider: 'fixture',
        id: 'fixture',
        name: 'Fixture',
        contextWindow: 1000,
        thinkingLevels: ['off'],
      },
      thinkingLevel: 'off',
      fast: false,
      context: { tokens: 0, window: 1000, estimated: false },
      quota: { reason: 'Fixture' },
    },
    messages: [],
    partial: '',
    tools: [],
    pending: [],
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      costLabel: '$0.00',
      models: [],
    },
  };

  const client = new QueryClient();

  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  const warnings = spyOn(console, 'warn');

  try {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <RouterContextProvider router={router}>
          <Conversation snapshot={data} />
        </RouterContextProvider>
      </QueryClientProvider>,
    );

    expect(warnings).not.toHaveBeenCalled();
    expect(html.match(/aria-label="Fork to Pi"/g)).toHaveLength(1);

    const timeline = html.indexOf('class="timeline-region"');

    expect(html.slice(0, timeline)).toContain('Fork to Pi');
    expect(html.slice(timeline)).not.toContain('Fork to Pi');
  } finally {
    warnings.mockRestore();
    client.clear();
  }
});

it('retries a failed fork as it was, forks once, and forks again only once the conversation moved on', () => {
  const failed = { requestId: 'one', checkpointId: 'c1' };
  const base = { idle: false, outdated: false, requestId: 'one', latest: 'c2' };

  expect(nextFork({ ...base, failed })).toBe(failed);
  expect(nextFork({ ...base, idle: true })).toEqual({ requestId: 'one', checkpointId: 'c2' });
  expect(nextFork(base)).toBeUndefined();
  expect(nextFork({ ...base, outdated: true })).toMatchObject({ checkpointId: 'c2' });
  expect(nextFork({ ...base, outdated: true })?.requestId).not.toBe('one');
  expect(nextFork({ ...base, idle: true, latest: undefined })).toBeUndefined();
});
