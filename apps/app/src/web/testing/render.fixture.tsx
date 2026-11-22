import { expect } from 'bun:test';

import type { QueryClient } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  type AnyRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import {
  renderComponent,
  type RenderOptions,
  restoreAfterTest,
  setTestTimeZone,
  testQueryClient,
} from '@visor/testing/render.fixture';
import type { ReactElement } from 'react';

import type { DesktopBrowserBridge } from '@/desktop/interactions';
import { DASHBOARD_KEY, NEEDS_KEY } from '@/web/data/query-keys';
import { dashboard as dashboardFixture } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { forgetRememberedSearch } from '@/web/router/remembered-search';
import { forgetClocks } from '@/web/shared/useNow';
import { fetchedEventSource } from '@/web/testing/event-source.fixture';
import { answerNeeds, cachedNeedsSources } from '@/web/tickets/needs-backend.fixture';

type RootOptions = NonNullable<Parameters<typeof createRootRoute>[0]>;

type WebRenderOptions = Omit<RenderOptions, 'wrapper'> & {
  /** What the dashboard query holds, the shared fixture's by default; null leaves it empty. */
  dashboard?: Dashboard | null;
  /** Where the router starts, with any search: `/` by default. */
  route?: string;
  /** The search the root route checks, as the page's own route does. */
  validateSearch?: RootOptions['validateSearch'];
  /**
   * The routes under the root, for a component that links or matches them; `ui` shows theirs
   * through an `<Outlet />`. Without them any path matches, with nothing under the root.
   */
  routes?: (root: AnyRootRoute) => AnyRoute[];
  /** The desktop app's bridge, as its preload adds it, until the test ends; a browser without. */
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

// A router per render, so no test sees where another one went.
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

/**
 * Renders an app component as its fixture page would: as the root route of a router of its own,
 * loaded before it renders, with the app's preferences and the dashboard. Its file needs the
 * happy-dom comment.
 */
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

  // Before the router loads, as the page has both before it runs.
  if (desktop) setDesktopBridge(desktop);

  if (timeZone) setTestTimeZone(timeZone);

  if (dashboard) queryClient.setQueryData(DASHBOARD_KEY, dashboard);

  fetchedEventSource();

  const router = fixtureRouter(ui, route, { validateSearch, routes, queryClient });

  await router.load();

  const view = renderComponent(<RouterProvider router={router} />, {
    ...options,
    // Needs you as the server lists and streams it from what the cache holds, unless the test
    // answers it.
    handleRequest: async (request) =>
      (await options.handleRequest?.(request)) ??
      answerNeeds(request, () => cachedNeedsSources(queryClient)),
    queryClient,
    wrapper: PreferencesProvider,
  });

  return { ...view, router };
};

/** Waits for Needs you's first answer to land and render, as it does after a page load. */
export const needsLanded = async (client: QueryClient) => {
  await waitFor(() =>
    expect(client.getQueriesData({ queryKey: NEEDS_KEY }).some(([, data]) => data)).toBe(true),
  );
  await act(async () => {});
};
