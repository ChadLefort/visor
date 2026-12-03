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
import { PiForkPanel } from './PiForkButton';

const fork = {
  id: 'a'.repeat(64),
  ticketKey: 'PROJ-42',
  checkpointId: 'checkpoint',
  createdAt: '2026-01-01T00:00:00.000Z',
  contextScope: 'main-current-context' as const,
  messageCount: 240,
  sha256: 'b'.repeat(64),
  bytes: 1024,
};

const command = {
  forkId: fork.id,
  cwd: '/private/context',
  contextOnly: true as const,
  command: "cd '/private/context' && pi --session '/private/resume.jsonl'",
};

const props = {
  preparation: { checkpointId: 'checkpoint' },
  busy: false,
  forkAttempted: false,
  canRefresh: false,
  copyStatus: 'idle' as const,
  onRefresh: () => {},
  onFork: () => {},
  onCopy: () => {},
};

it('offers only export, download and explicit command copy with selectable fallback', () => {
  let copies = 0;

  const html = renderToStaticMarkup(
    <PiForkPanel
      {...props}
      fork={fork}
      command={command}
      onCopy={() => {
        copies++;
      }}
    />,
  );

  expect(copies).toBe(0);
  expect(html).toContain('role="status">Session ready · 240 messages.');
  expect(html).not.toContain('Create Pi session');
  expect(html).not.toContain('Preparing…');
  expect(html).not.toContain('Pi session ready');
  expect(html).toContain('Download session');
  expect(html).toContain('Copy command');
  expect(html).toContain('<textarea');
  expect(html.toLowerCase()).toContain('readonly');
  expect(html).toContain('pi --session');
  expect(html).toContain('computer hosting the app');
  expect(html).toContain('not a sandbox');
  expect(html).toContain('The app keeps running');
  expect(html).toContain('changes do not sync back');
  expect(html).toContain('download stays unchanged');
  expect(html).toContain('stop the task in the app and verify its work and cleanup have finished');
  expect(html).toContain('Don’t let both sessions write there');
  expect(html).toContain('What’s copied');
  expect(
    renderToStaticMarkup(<PiForkPanel {...props} command={command} copyStatus="manual" />),
  ).toContain('Select and copy the command above');
  expect(
    renderToStaticMarkup(<PiForkPanel {...props} command={command} copyStatus="copied" />),
  ).toContain('Copied. Run it in your terminal');
});

it('disables unavailable or exhausted create attempts and removes the action after success', () => {
  const ready = renderToStaticMarkup(<PiForkPanel {...props} />);

  expect(ready).toContain('Create Pi session');
  expect(ready).not.toContain('disabled=""');
  expect(ready).not.toContain('Session ready');

  for (const state of [
    { preparation: undefined },
    { busy: true, forkAttempted: true },
    { forkAttempted: true, error: 'Session creation failed.' },
  ]) {
    const html = renderToStaticMarkup(<PiForkPanel {...props} {...state} />);

    expect(html).toMatch(/<button[^>]*disabled=""/);
    expect(html).not.toContain('Download session');
  }

  const created = renderToStaticMarkup(<PiForkPanel {...props} fork={fork} forkAttempted />);

  expect(created).toContain('Session ready · 240 messages.');
  expect(created).toContain('Download session');
  expect(created).not.toContain('<button');
});

it('retries a lost response and offers the latest conversation once it moves on', () => {
  const lost = renderToStaticMarkup(
    <PiForkPanel {...props} forkAttempted retryable error="Network error." />,
  );

  expect(lost).toContain('Try again');
  expect(lost).not.toMatch(/<button[^>]*disabled=""/);

  const outdated = renderToStaticMarkup(
    <PiForkPanel {...props} fork={fork} forkAttempted outdated />,
  );

  expect(outdated).toContain('Download session');
  expect(outdated).toContain('Fork the latest conversation');
});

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
