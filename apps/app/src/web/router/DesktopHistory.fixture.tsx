import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { FILE_BACK } from '@visor/editor/tab-commands';
import { useCommands } from '@visor/ui/commands/registry';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { DesktopHistory } from './DesktopHistory';

window.visorDesktop = fakeDesktopBridge();

const EditorFiles = () => {
  const [behind, setBehind] = useState(1);

  useCommands(
    behind
      ? [{ id: FILE_BACK, label: 'Back', icon: ArrowLeft, run: () => setBehind(behind - 1) }]
      : [],
  );

  return <output>{behind} files behind</output>;
};

const root = createRootRoute({
  component: () => (
    <>
      <DesktopHistory />
      {location.search.includes('files') && <EditorFiles />}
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
