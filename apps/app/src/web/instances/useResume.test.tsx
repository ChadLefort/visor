/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act } from '@testing-library/react';
import { paneLayout } from '@visor/shared/panes/pane-layout';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { paneWindow } from '~/web/panes/window/pane-window';
import type { PageRouter } from '~/web/panes/window/pane-window';
import { WindowRouter } from '~/web/panes/window/WindowRouter';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useResume } from './useResume';

const PANE = 'a0000000';

const Resume = () => {
  useResume();

  return null;
};

afterEach(() => paneWindow.setState({ split: undefined, appRouter: undefined }));

it("reports the window's address while a pane has the page, with its docked terminal", async () => {
  const pages: string[] = [];

  const { router: app } = await renderWebComponent(
    <WindowRouter>
      <Resume />
    </WindowRouter>,
    { route: '/todos', desktop: fakeDesktopBridge({ reportPage: (href) => pages.push(href) }) },
  );

  // oxlint-disable-next-line visor/comments -- the app's route tree types don't fit a bare one
  const router = createRouter({
    ...app.options,
    history: createMemoryHistory({ initialEntries: ['/todos'] }),
  }) as unknown as PageRouter;

  act(() =>
    paneWindow.setState({
      split: {
        tabs: [{ id: 'f0000000', layout: paneLayout(PANE) }],
        tab: 'f0000000',
        layout: paneLayout(PANE),
        contents: { [PANE]: { kind: 'page', router, ready: true } },
        order: [PANE],
        room: { x: 0, y: 0, width: 1000, height: 600 },
        frames: {},
        page: PANE,
        router,
      },
    }),
  );
  pages.length = 0;
  await act(() => router.navigate({ to: '/calendar' }));
  await act(async () => app.history.push('/chat/A-1?terminal=open'));

  expect(pages).toEqual(['/chat/A-1?terminal=open']);
});
