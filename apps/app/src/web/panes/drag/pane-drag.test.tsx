/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { paneFrames } from '@visor/shared/panes/pane-frames';
import { paneLayout, splitPane } from '@visor/shared/panes/pane-layout';
import { leaves } from '@visor/shared/panes/pane-tree';
import { useRef } from 'react';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { PaneDividers } from '../dividers/PaneDividers';
import { PaneHeader } from '../header/PaneHeader';
import { paneWindow } from '../window/pane-window';
import type { PageRouter } from '../window/pane-window';
import { PaneDrops } from './PaneDrops';

const LEFT = 'a0000000';
const RIGHT = 'b0000000';
const TAB = 'f0000000';
const ROOM = { x: 0, y: 0, width: 1000, height: 600 };

// oxlint-disable-next-line visor/comments -- the app's route tree types don't fit a bare one
const routerAt = (path: string) =>
  createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: [path] }),
  }) as unknown as PageRouter;

const Arrangement = () => {
  const area = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={(element) => {
        area.current = element;
        paneWindow.setState({ area: element ?? undefined });
      }}
    >
      {[LEFT, RIGHT].map((id) => (
        <div key={id} data-pane={id}>
          <PaneHeader id={id} />
        </div>
      ))}
      <PaneDividers area={area} />
      <PaneDrops area={area} />
    </div>
  );
};

const open = () => {
  const layout = splitPane(paneLayout(LEFT), LEFT, 'right', RIGHT, ROOM);
  const router = routerAt('/todos');

  if (!layout) throw new Error('no room');

  paneWindow.setState({
    split: {
      tabs: [{ id: TAB, layout }],
      tab: TAB,
      layout,
      contents: {
        [LEFT]: { kind: 'page', router, ready: true },
        [RIGHT]: { kind: 'page', router: routerAt('/calendar'), ready: true },
      },
      order: [LEFT, RIGHT],
      room: ROOM,
      frames: paneFrames(layout.root, ROOM).panes,
      page: LEFT,
      router,
    },
  });

  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

  client.setQueryData(DASHBOARD_KEY, dashboard);

  return render(
    <QueryClientProvider client={client}>
      <RouterContextProvider router={router}>
        <Arrangement />
      </RouterContextProvider>
    </QueryClientProvider>,
  );
};

const pointer = { button: 0, pointerId: 1 };

const nextFrame = () =>
  act(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(resolve);
      }),
  );

const widthOf = (id: string) => paneWindow.getState().split?.frames[id]?.width;

afterEach(() => paneWindow.setState({ split: undefined, area: undefined }));

it('resizes the panes themselves while a divider is dragged, and keeps them on release', async () => {
  const view = open();
  const left = view.container.querySelector<HTMLElement>(`[data-pane="${LEFT}"]`);
  const divider = screen.getByRole('separator');

  fireEvent.pointerDown(divider, { ...pointer, clientX: 500, clientY: 300 });
  fireEvent.pointerMove(divider, { ...pointer, clientX: 600, clientY: 300 });
  await nextFrame();

  expect(left?.style.width).toBe('596px');
  expect(widthOf(LEFT)).toBe(496);

  fireEvent.pointerUp(divider, { ...pointer, clientX: 600, clientY: 300 });
  await waitFor(() => expect(widthOf(LEFT)).toBe(596));
});

it('puts the panes back when a divider drag is cancelled with Escape', async () => {
  const view = open();
  const left = view.container.querySelector<HTMLElement>(`[data-pane="${LEFT}"]`);
  const divider = screen.getByRole('separator');

  fireEvent.pointerDown(divider, { ...pointer, clientX: 500, clientY: 300 });
  fireEvent.pointerMove(divider, { ...pointer, clientX: 600, clientY: 300 });
  await nextFrame();
  fireEvent.keyDown(divider, { key: 'Escape' });

  expect(left?.style.width).toBe('496px');
  expect(widthOf(LEFT)).toBe(496);
});

it('swaps two panes when one is dropped by its header onto the middle of the other', async () => {
  open();

  const header = screen.getByText('Todos');

  fireEvent.pointerDown(header, { ...pointer, clientX: 100, clientY: 18 });
  fireEvent.pointerMove(header, { ...pointer, clientX: 750, clientY: 300 });
  fireEvent.pointerUp(header, { ...pointer, clientX: 750, clientY: 300 });

  await waitFor(() => {
    const root = paneWindow.getState().split?.layout.root;

    expect(root && leaves(root)).toEqual([RIGHT, LEFT]);
  });
});
