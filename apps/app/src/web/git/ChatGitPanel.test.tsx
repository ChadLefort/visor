/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import type { GitFileDiff, GitStatus } from '@visor/shared/git/git';
import { renderComponent } from '@visor/testing/render.fixture';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import type { ReactNode } from 'react';

import { changesLayout } from './changes-layout';
import { ChatGitPanel } from './ChatGitPanel';
import type { ChatGitView } from './ChatGitPanel';
import { fileDiffQuery, statusQuery } from './git-api';
import { fixtureStatus } from './git-backend.fixture';
import { GitWindow } from './GitWindow';

const TARGET = { key: 'TEST-431' } as const;
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const createClient = (status: GitStatus, files: Record<string, GitFileDiff> = {}) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, refetchInterval: false },
    },
  });

  client.setQueryData(statusQuery(TARGET).queryKey, status);
  client.setQueryData(['dashboard'], {
    tickets: [],
    chats: [],
    projects: [],
    drafts: [],
  });

  for (const [path, diff] of Object.entries(files)) {
    client.setQueryData(fileDiffQuery(TARGET, path, 'unstaged').queryKey, diff);
  }

  return client;
};

const wrap = (client: QueryClient, children: ReactNode) => (
  <QueryClientProvider client={client}>
    <ContextMenuProvider>{children}</ContextMenuProvider>
  </QueryClientProvider>
);

test('ChatGitPanel opens untracked files in ChangeView and tracked or staged files in DiffViewer', async () => {
  changesLayout.setState({ layout: 'list' });

  const client = createClient(fixtureStatus());
  const opened: ChatGitView[] = [];

  const { user } = renderComponent(
    wrap(
      client,
      <ChatGitPanel
        ticketKey={TARGET.key}
        scope="working"
        onScope={() => {}}
        tab="changes"
        onTab={() => {}}
        onOpen={(view) => opened.push(view)}
      />,
    ),
  );

  const unstaged = screen.getByRole('grid', { name: 'Unstaged files' });
  const staged = screen.getByRole('grid', { name: 'Staged files' });

  await user.click(within(unstaged).getByRole('button', { name: 'View notes.md' }));
  await user.click(within(unstaged).getByRole('row', { name: /notes\.md/ }));
  await user.click(within(unstaged).getByRole('row', { name: /index\.html/ }));
  await user.click(within(staged).getByRole('row', { name: /src\/banner\.ts/ }));

  expect(opened).toEqual([
    { kind: 'change', side: 'unstaged', path: 'notes.md' },
    { kind: 'change', side: 'unstaged', path: 'notes.md' },
    { kind: 'diff', scope: 'working', file: 'index.html' },
    { kind: 'diff', scope: 'working', file: 'src/banner.ts' },
  ]);
});

test('GitWindow previews an empty untracked file directly, links back to Working tree, and redirects after stage or discard', async () => {
  changesLayout.setState({ layout: 'list' });
  globalThis.fetch = (async () => Response.json({})) as unknown as typeof fetch;

  const initial = fixtureStatus();

  const client = createClient(initial, {
    'notes.md': { path: 'notes.md', patch: '', head: '', binary: false, hunks: [] },
  });

  const views: ChatGitView[] = [];
  const view: ChatGitView = { kind: 'change', side: 'unstaged', path: 'notes.md' };

  const { user } = renderComponent(
    wrap(
      client,
      <GitWindow
        ticketKey={TARGET.key}
        isOpen
        view={view}
        onView={(next) => views.push(next)}
        onOpenChange={() => {}}
      />,
    ),
  );

  const changeRegion = screen.getByRole('region', { name: 'notes.md, unstaged' });

  expect(within(changeRegion).getByText('This untracked file is empty.')).toBeTruthy();
  expect(within(changeRegion).queryByRole('group', { name: 'Side' })).toBeNull();
  expect(within(changeRegion).getByRole('button', { name: 'Stage file' })).toBeTruthy();
  expect(within(changeRegion).getByRole('button', { name: 'Discard' })).toBeTruthy();

  await user.click(within(changeRegion).getByRole('button', { name: 'Working tree' }));
  expect(views).toEqual([{ kind: 'diff', scope: 'working' }]);

  client.setQueryData(statusQuery(TARGET).queryKey, {
    ...initial,
    staged: [...initial.staged, { path: 'notes.md', change: 'added', added: 0, removed: 0 }],
    unstaged: initial.unstaged.filter((file) => file.path !== 'notes.md'),
  });

  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'notes.md, unstaged' })).toBeNull(),
  );
  expect(screen.getByRole('button', { name: 'Refresh diff' })).toBeTruthy();

  client.setQueryData(statusQuery(TARGET).queryKey, initial);
  await waitFor(() =>
    expect(screen.getByRole('region', { name: 'notes.md, unstaged' })).toBeTruthy(),
  );

  client.setQueryData(statusQuery(TARGET).queryKey, {
    ...initial,
    unstaged: initial.unstaged.filter((file) => file.path !== 'notes.md'),
  });

  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'notes.md, unstaged' })).toBeNull(),
  );
  expect(screen.getByRole('button', { name: 'Refresh diff' })).toBeTruthy();
});
