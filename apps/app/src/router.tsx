import { focusManager, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { createIsomorphicFn } from '@tanstack/react-start';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { ApiError } from '@visor/ui/api';

import { getNonce } from '~/lib/nonce.server';
import { watchDashboardLinks } from '~/web/data/dashboard-links';
import { SESSION_KEY } from '~/web/data/query-keys';
import { watchChunkLoads } from '~/web/router/new-build';
import { RouteError, RouteNotFound, RoutePending } from '~/web/router/RouteStates';

import { routeTree } from './routeTree.gen';

const requestNonce = createIsomorphicFn()
  .server(() => getNonce())
  .client(() => undefined);

// The desktop window stays visible behind other apps, so switching back to it is a window focus
// rather than a visibility change. Either one reads stale queries again.
focusManager.setEventListener((handleFocus) => {
  if (typeof window === 'undefined') return undefined;

  const refocus = () => handleFocus();

  window.addEventListener('focus', refocus);
  document.addEventListener('visibilitychange', refocus);

  return () => {
    window.removeEventListener('focus', refocus);
    document.removeEventListener('visibilitychange', refocus);
  };
});

// From the first load on, since a page served before an update fails on its own first import.
watchChunkLoads();

export const getRouter = () => {
  const handleAuthError = (error: Error) => {
    if (error instanceof ApiError && error.status === 401) {
      queryClient.setQueryData(SESSION_KEY, { authenticated: false, requiresAuth: true });
    }
  };

  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: handleAuthError }),
    mutationCache: new MutationCache({ onError: handleAuthError }),
    defaultOptions: {
      queries: {
        staleTime: QUERY_TIMING.standard.fresh,
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      },
      mutations: { retry: false },
    },
  });

  watchDashboardLinks(queryClient);

  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // The page scrolls in the main column, not the window, so a new page starts that at the top
    // and Back puts it where it was. Kept by path, so a tab or filter in the URL leaves it alone.
    scrollToTopSelectors: ['window', '#main-content'],
    getScrollRestorationKey: (location) => location.pathname,
    // Fades only on a new path (motion.css), and never under the launch intro, which a transition's
    // snapshot would freeze mid-flight. The Mac app's see-through window would show the desktop
    // through the fade, so it swaps pages at once.
    defaultViewTransition: {
      types: ({ pathChanged, fromLocation, toLocation }) => {
        const withinSettings =
          fromLocation?.pathname.startsWith('/settings') &&
          toLocation.pathname.startsWith('/settings');

        return fromLocation &&
          pathChanged &&
          !withinSettings &&
          !document.querySelector('.launch-intro') &&
          !document.documentElement.hasAttribute('data-desktop-frame')
          ? ['page']
          : false;
      },
    },
    // TanStack Query caches route data, so the router keeps none of its own.
    defaultPreload: 'intent',
    defaultGcTime: 0,
    defaultPreloadGcTime: 0,
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: RoutePending,
    defaultPendingMs: 300,
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: RouteNotFound,
    ssr: { nonce: requestNonce() },
  });
};

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
    server: { requestContext: { clientAddress: string | undefined } };
  }

  interface HistoryState {
    // oxlint-disable-next-line visor/comments -- the sidebar and a page navigate with the same router, and a chat that starts slowly opens after its pane lost focus
    fromPage?: boolean;
  }
}
