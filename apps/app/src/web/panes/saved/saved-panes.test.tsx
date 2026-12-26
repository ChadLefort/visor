/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, spyOn } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router';
import { act, render, waitFor } from '@testing-library/react';

import { dissolve, restore } from '../stage/actions';
import { paneWindow } from '../window/pane-window';
import type { PageRouter } from '../window/pane-window';
import { useSavedPanes } from './saved-panes';
import type { SavedPanes } from './saved-panes';

const PAGE = 'a0000000';
const ALIVE = 'b0000000';
const ENDED = 'c0000000';
const EMPTY = 'd0000000';
const BEHIND = 'e0000000';
const TABS = ['f0000000', 'f1111111'] as const;

const column = (...children: string[]) => ({
  axis: 'column' as const,
  children,
  shares: children.map(() => 1 / children.length),
});

const front = {
  id: TABS[0],
  layout: {
    root: column(PAGE, ALIVE, ENDED, EMPTY),
    focused: ALIVE,
    focusOrder: [ALIVE, PAGE],
  },
};

const behind = {
  id: TABS[1],
  name: 'Later',
  layout: { root: BEHIND, focused: BEHIND, focusOrder: [BEHIND] },
};

const kept: SavedPanes = {
  at: '/todos',
  tab: front.id,
  tabs: [front],
  contents: {
    [PAGE]: { href: '/calendar' },
    [ALIVE]: { shell: 'pane-1111111111111111', folder: '/fixture' },
    [ENDED]: { shell: 'pane-2222222222222222', folder: '/fixture' },
    [EMPTY]: {},
  },
};

// oxlint-disable-next-line visor/comments -- the app's route tree types don't fit a bare one
const appRouter = () =>
  createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/todos'] }),
    context: { queryClient: new QueryClient() },
  }) as unknown as PageRouter;

const mount = async () => {
  const router = appRouter();
  const area = document.createElement('div');

  document.body.append(area);
  await router.load();
  paneWindow.setState({ appRouter: router, area });

  return router;
};

const Keeper = () => {
  useSavedPanes();

  return null;
};

const stored = () => localStorage.getItem('visor:panes:layout');

beforeEach(() => {
  spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({ shells: [{ id: 'pane-1111111111111111' }] }),
  );
});

afterEach(async () => {
  await dissolve();
  paneWindow.setState({ appRouter: undefined, area: undefined, home: PAGE });
  document.body.replaceChildren();
  window.history.replaceState(null, '', '/');
});

it('brings back the page at the opened address, live shells and empty panes', async () => {
  await mount();
  await restore(kept);

  const split = paneWindow.getState().split;
  const page = split?.contents[PAGE];

  expect(split?.order).toEqual([PAGE, ALIVE, ENDED, EMPTY]);
  expect(split?.page).toBe(PAGE);
  expect(split?.layout.focused).toBe(ALIVE);
  // oxlint-disable-next-line visor/comments -- the address wins over the copy saved beside it
  expect(page?.kind === 'page' && page.router.history.location.href).toBe('/todos');
  expect(split?.contents[ALIVE]).toMatchObject({ kind: 'terminal', folder: '/fixture' });
  expect(split?.contents[ENDED]).toEqual({ kind: 'empty', reason: 'That terminal has closed.' });
  expect(split?.contents[EMPTY]).toEqual({ kind: 'empty' });
});

it('leaves the window whole when the saved layout is not sound', async () => {
  await mount();
  await restore({
    ...kept,
    tabs: [{ ...front, layout: { root: column(PAGE, PAGE), focused: PAGE, focusOrder: [] } }],
  });

  expect(paneWindow.getState().split).toBeUndefined();
});

it('leaves the window whole when two tabs name the same pane', async () => {
  await mount();
  await restore({ ...kept, tabs: [front, { ...front, id: TABS[1] }] });

  expect(paneWindow.getState().split).toBeUndefined();
});

it('brings the other tabs back behind the one that was shown', async () => {
  await mount();
  await restore({
    ...kept,
    tabs: [behind, front],
    contents: { ...kept.contents, [BEHIND]: { href: '/jira' } },
  });

  const split = () => paneWindow.getState().split;

  expect(split()?.tabs.map(({ id, name }) => [id, name])).toEqual([
    [TABS[1], 'Later'],
    [TABS[0], undefined],
  ]);
  expect(split()?.tab).toBe(TABS[0]);
  expect(split()?.page).toBe(PAGE);

  await waitFor(() => expect(split()?.contents[BEHIND]).toMatchObject({ ready: true }));

  const page = split()?.contents[BEHIND];

  expect(page?.kind === 'page' && page.router.history.location.href).toBe('/jira');
});

it('saves a split window under its address, and drops it at one pane', async () => {
  window.history.replaceState(null, '', '/todos?terminal=open');
  await mount();

  const view = render(<Keeper />);

  await act(() => restore(kept));
  window.dispatchEvent(new Event('pagehide'));

  const written = () => JSON.parse(stored() ?? '{}').state;

  expect(written().at).toBe('/todos?terminal=open');
  expect(written().tabs).toEqual(kept.tabs);
  expect(written().contents).toEqual({
    [PAGE]: { href: '/todos' },
    [ALIVE]: { shell: 'pane-1111111111111111', folder: '/fixture' },
    [ENDED]: {},
    [EMPTY]: {},
  });

  act(() => paneWindow.setState({ split: undefined }));

  expect(written()?.at).toBeUndefined();
  view.unmount();
});

it('leaves what another window saved alone when this one never split', async () => {
  const other = JSON.stringify({ state: kept, version: 1 });

  localStorage.setItem('visor:panes:layout', other);
  await mount();

  const view = render(<Keeper />);

  window.dispatchEvent(new Event('pagehide'));
  view.unmount();

  expect(stored()).toBe(other);
});
