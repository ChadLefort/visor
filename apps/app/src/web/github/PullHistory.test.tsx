/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { pullHistoryBackend } from './pull-history-data.fixture';
import { pullHistoryClient, PullHistoryFixture, pullHistoryRoutes } from './PullHistory.fixture';

type Backend = ReturnType<typeof pullHistoryBackend>;

const openPage = async (backend: Backend, route: string, last?: { unmount: () => void }) => {
  last?.unmount();

  return renderWebComponent(<PullHistoryFixture />, {
    route,
    routes: pullHistoryRoutes,
    queryClient: pullHistoryClient(),
    handleRequest: backend.handleRequest,
  });
};

const titles = () =>
  [...document.querySelectorAll('.page-row-title')].map((node) => node.textContent);

const waitRows = (expected: string[]) => waitFor(() => expect(titles()).toEqual(expected));

const readSearch = () => JSON.parse(document.querySelector('[data-route]')?.textContent ?? 'null');

const stateTrigger = () => {
  const trigger = document.querySelector('button[aria-label^="GitHub filters"]');

  return [trigger?.getAttribute('aria-label'), trigger?.textContent];
};

const stateItem = (state: string) => {
  const item = document.querySelector<HTMLElement>(
    `[role="menuitemcheckbox"][data-key="show:${state}"]`,
  );

  if (!item) throw new Error(`The ${state} state is missing.`);

  return item;
};

const historyStates = (user: Awaited<ReturnType<typeof openPage>>['user']) => ({
  open: async () => {
    const trigger = document.querySelector<HTMLElement>('button[aria-label^="GitHub filters"]');

    act(() => trigger?.focus());
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(stateItem('closed').closest('.filter-popover')?.contains(document.activeElement)).toBe(
        true,
      ),
    );
  },
  choose: async (state: string) => {
    act(() => stateItem(state).focus());
    await user.keyboard(' ');
  },
  clear: async () => {
    act(() => screen.getByRole('menuitem', { name: 'Clear filters' }).focus());
    await user.keyboard(' ');
  },
  close: async () => {
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  },
});

const counts = () =>
  [...document.querySelectorAll<HTMLElement>('[data-key^="show:"]')].map((item) => ({
    state: item.dataset.key?.replace('show:', ''),
    count: item.querySelector('.filter-chip-count')?.textContent ?? null,
  }));

it('owner PR history fetches only when chosen, combines, counts and clears states', async () => {
  const backend = pullHistoryBackend();
  let page = await openPage(backend, '/github/?tab=all');
  const states = historyStates(page.user);

  await waitRows(['open change 1', 'open change 2', 'open change 3', 'open change 7']);
  expect(backend.requests).toEqual(['open']);

  await states.open();
  expect(counts()).toEqual([
    { state: 'attention', count: '0' },
    { state: 'waiting', count: '0' },
    { state: 'ready', count: '3' },
    { state: 'draft', count: '1' },
    { state: 'merged', count: null },
    { state: 'closed', count: null },
  ]);
  await states.choose('merged');
  await waitRows(['merged change 4', 'merged change 5']);
  expect(readSearch()).toEqual({ tab: 'all', show: 'merged' });
  expect(backend.requests).toEqual(['open', 'merged']);
  await states.choose('closed');
  await waitRows(['merged change 4', 'merged change 5', 'closed change 6']);
  expect(backend.requests).toEqual(['open', 'merged', 'closed']);
  await states.choose('ready');
  await waitRows([
    'open change 1',
    'open change 3',
    'open change 7',
    'merged change 4',
    'merged change 5',
    'closed change 6',
  ]);
  expect(readSearch()).toEqual({ tab: 'all', show: ['ready', 'merged', 'closed'] });
  await states.close();
  expect(stateTrigger()).toEqual(['GitHub filters: Ready, Merged, Closed', '3']);
  expect(document.querySelector('.panel-muted')?.textContent).toBe(
    'The 100 most recently updated merged and closed pull requests.',
  );
  expect(
    [...document.querySelectorAll('.page-tabs .subtle-count')].map((node) => node.textContent),
  ).toEqual(['2', '1', '4']);

  const yours = document.querySelector<HTMLElement>('.page-tabs a');

  if (!yours) throw new Error('The Your PRs tab is missing.');

  await page.user.click(yours);
  await waitFor(() => expect(readSearch()).toEqual({ show: ['merged', 'closed'] }));
  await waitRows(['merged change 4', 'merged change 5', 'closed change 6']);
  expect(
    [...document.querySelectorAll('.pull-state-icon')].map((icon) =>
      icon.getAttribute('aria-label'),
    ),
  ).toEqual(['Merged', 'Merged', 'Closed']);
  await states.open();
  await states.choose('merged');
  await waitRows(['closed change 6']);
  await states.close();
  expect(readSearch()).toEqual({ show: 'closed' });
  expect(stateTrigger()).toEqual(['GitHub filters: Closed', '1']);
  expect(document.querySelector('.page-card-heading .subtle-count')?.textContent).toBe('1');
  await states.open();
  await states.clear();
  await states.close();
  await waitRows(['open change 1', 'open change 2']);
  expect(readSearch()).toEqual({});

  page = await openPage(backend, '/github/?tab=all&show=closed&repo=example/site&label=bug', page);
  await waitRows(['closed change 6']);
  expect(readSearch()).toEqual({ tab: 'all', show: 'closed', repo: 'example/site', label: 'bug' });

  const filters = historyStates(page.user);

  await filters.open();
  await filters.clear();
  await filters.close();
  await waitRows(['open change 1', 'open change 2', 'open change 3', 'open change 7']);
  expect(readSearch()).toEqual({ tab: 'all' });

  backend.requests.length = 0;
  await openPage(backend, '/github/?tab=review&show=merged', page);
  await waitRows(['open change 3']);
  expect(backend.requests).toEqual(['open']);
  expect(document.querySelector('[aria-label="GitHub filters: Merged"]')).toBeNull();
});

it('a history read failure shows an error rather than open rows, and refresh recovers', async () => {
  const backend = pullHistoryBackend();

  backend.failHistory(true);

  const { user } = await openPage(backend, '/github/?show=closed');

  await waitFor(() => expect(document.body.textContent).toContain('Fixture history unavailable.'));
  expect(document.querySelectorAll('.page-row')).toHaveLength(0);
  backend.failHistory(false);
  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitRows(['closed change 6']);
});
