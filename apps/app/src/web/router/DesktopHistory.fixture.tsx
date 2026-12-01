import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { DesktopHistory } from './DesktopHistory';

window.visorDesktop = fakeDesktopBridge();

const root = createRootRoute({
  component: () => (
    <>
      <DesktopHistory />
      <Outlet />
    </>
  ),
});

const page = createRoute({
  getParentRoute: () => root,
  path: '$',
  component: () => (
    <main>
      <pre style={{ width: 300, overflowX: 'auto' }}>{'const line = 1;'.repeat(60)}</pre>
    </main>
  ),
});

const router = createRouter({
  routeTree: root.addChildren([page]),
  history: createBrowserHistory(),
});

const element = document.createElement('div');

document.body.append(element);
createRoot(element).render(
  <PreferencesProvider>
    <RouterProvider router={router} />
  </PreferencesProvider>,
);
