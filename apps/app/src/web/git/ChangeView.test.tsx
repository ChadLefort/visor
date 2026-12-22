/** @vitest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import type { ReactNode } from 'react';

import { fileDiffQuery, statusQuery } from './git-api';
import { fixtureStatus } from './git-backend.fixture';

// oxlint-disable-next-line visor/comments -- Bun can't load @pierre/diffs' worker
// Bun can't start @pierre/diffs' worker, and the pool's retries call requestAnimationFrame after
// happy-dom has gone, which fails the run between tests.
await mock.module('@visor/editor/code-view/DiffWorkerPool', () => ({
  DiffWorkerPool: ({ children }: { children: ReactNode }) => children,
}));

const { ChangeView } = await import('./ChangeView');

const TARGET = { key: 'TEST-431' } as const;

const changedPage = (hosted: boolean) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  client.setQueryData(statusQuery(TARGET).queryKey, fixtureStatus());
  client.setQueryData(fileDiffQuery(TARGET, 'index.html', 'unstaged').queryKey, {
    path: 'index.html',
    patch: '',
    head: '',
    binary: false,
    hunks: [],
  });

  renderComponent(
    <QueryClientProvider client={client}>
      <ChangeView
        target={TARGET}
        path="index.html"
        side="unstaged"
        onSide={() => {}}
        hosted={hosted ? { layout: 'unified' } : undefined}
      />
    </QueryClientProvider>,
  );

  return screen.getByRole('region', { name: 'index.html, unstaged' });
};

test('a changed file in the app has its own side switch and Stage file', () => {
  const change = changedPage(false);

  expect(within(change).getByRole('group', { name: 'Side' })).toBeTruthy();
  expect(within(change).getByRole('button', { name: 'Stage file' })).toBeTruthy();
});

test("a changed file the iPhone hosts leaves its side switch and Stage file to the phone's bar", () => {
  const change = changedPage(true);

  expect(within(change).queryByRole('group', { name: 'Side' })).toBeNull();
  expect(within(change).queryByRole('button', { name: 'Stage file' })).toBeNull();
});
