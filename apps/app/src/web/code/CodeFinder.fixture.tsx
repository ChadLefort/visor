import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { EditorHostContext } from '@visor/editor/host';
import { editorSettings } from '@visor/editor/settings/store';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { editorHost } from './editor-host';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { CodeFile } from '@visor/editor/testing/browser/CodeFile.tsx';
import { available, runShortcut } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { setVimMode } from '@/web/keys/vim-preference';
import { LeaderKeys } from '@/web/vim/LeaderKeys';
import { useVimNavigation } from '@/web/vim/useVimNavigation';

import { HostedCodeFinder } from './HostedCodeFinder';

const search = new URLSearchParams(location.search);
const folder = search.get('folder') ?? '';
const tabs = search.getAll('tab');

setVimMode(true);
editorSettings.setState({ inApp: true });

window.addEventListener('keydown', (event) => {
  if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
});

Object.assign(window, { commandIds: () => available().map(({ id }) => id) });

const VimNavigation = () => {
  useVimNavigation();

  return null;
};

// The finder and some open tabs, as the Code view has them, with the app's Vim keys.
const App = () => (
  <EditorHostContext value={editorHost}>
    <ContextMenuProvider>
      {tabs.map((path) => (
        <div key={path} data-tab={path} style={{ flex: 1, minWidth: 0 }}>
          <CodeFile folder={folder} path={path} editor />
        </div>
      ))}
      <HostedCodeFinder />
      <LeaderKeys />
      <VimNavigation />
    </ContextMenuProvider>
  </EditorHostContext>
);

const router = createRouter({
  routeTree: createRootRoute({ component: App }),
  history: createMemoryHistory({ initialEntries: ['/code'] }),
});

// Its first load would otherwise remount all this once it's already being used.
await router.load();

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </PreferencesProvider>,
);
