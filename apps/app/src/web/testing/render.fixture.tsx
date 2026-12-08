import { expect } from 'bun:test';

import type { QueryClient } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { AnyRootRoute, AnyRoute } from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard as dashboardFixture } from '@visor/shared/home/dashboard.fixture';
import {
  renderComponent,
  restoreAfterTest,
  setTestTimeZone,
  testQueryClient,
} from '@visor/testing/render.fixture';
import type { RenderOptions } from '@visor/testing/render.fixture';
import type { ReactElement } from 'react';

import type { DesktopBrowserBridge } from '~/desktop/interactions';
import { DASHBOARD_KEY, NEEDS_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { forgetRememberedSearch } from '~/web/router/remembered-search';
import { forgetClocks } from '~/web/shared/useNow';
import { fetchedEventSource } from '~/web/testing/event-source.fixture';
import { answerNeeds, cachedNeedsSources } from '~/web/tickets/needs-backend.fixture';

type RootOptions = NonNullable<Parameters<typeof createRootRoute>[0]>;

type WebRenderOptions = Omit<RenderOptions, 'wrapper'> & {
  dashboard?: Dashboard | null;
  route?: string;
  validateSearch?: RootOptions['validateSearch'];
  routes?: (root: AnyRootRoute) => AnyRoute[];
  desktop?: DesktopBrowserBridge;
};

const setDesktopBridge = (bridge: DesktopBrowserBridge) => {
  const before = window.visorDesktop;

  window.visorDesktop = bridge;
  restoreAfterTest(() => {
    if (before) window.visorDesktop = before;
    else Reflect.deleteProperty(window, 'visorDesktop');
  });
};

const fixtureRouter = (
  ui: ReactElement,
  route: string,
  {
    validateSearch,
    routes,
    queryClient,
  }: Pick<WebRenderOptions, 'validateSearch' | 'routes'> & {
    queryClient: NonNullable<RenderOptions['queryClient']>;
  },
) => {
  const root = createRootRoute({ validateSearch, component: () => ui });

  return createRouter({
    context: { queryClient },
    routeTree: root.addChildren(
      routes?.(root) ?? [createRoute({ getParentRoute: () => root, path: '$' })],
    ),
    history: createMemoryHistory({ initialEntries: [route] }),
  });
};

/** The file calling this needs the happy-dom pragma. */
export const renderWebComponent = async (
  ui: ReactElement,
  {
    dashboard = dashboardFixture,
    route = '/',
    validateSearch,
    routes,
    queryClient = testQueryClient(),
    desktop,
    timeZone,
    ...options
  }: WebRenderOptions = {},
) => {
  // Search text and the clocks last for a visit, so each render starts a new one.
  forgetRememberedSearch();
  forgetClocks();

  // oxlint-disable-next-line visor/comments -- happy-dom keeps an address a test navigated to
  // happy-dom only sets the address when a page navigates, so a test that sends this one to another
  // instance would otherwise start the next test from there.
  const address = location.href;

  restoreAfterTest(() => {
    location.href = address;
  });

  // Before the router loads, as the page has both before it runs.
  if (desktop) setDesktopBridge(desktop);

  if (timeZone) setTestTimeZone(timeZone);

  if (dashboard) queryClient.setQueryData(DASHBOARD_KEY, dashboard);

  fetchedEventSource();

  const router = fixtureRouter(ui, route, { validateSearch, routes, queryClient });

  await router.load();

  const view = renderComponent(<RouterProvider router={router} />, {
    ...options,
    handleRequest: async (request) =>
      (await options.handleRequest?.(request)) ??
      answerNeeds(request, () => cachedNeedsSources(queryClient)),
    queryClient,
    wrapper: PreferencesProvider,
  });

  return { ...view, router };
};

export const needsLanded = async (client: QueryClient) => {
  await waitFor(() =>
    expect(client.getQueriesData({ queryKey: NEEDS_KEY }).some(([, data]) => data)).toBe(true),
  );
  await act(async () => {});
};
