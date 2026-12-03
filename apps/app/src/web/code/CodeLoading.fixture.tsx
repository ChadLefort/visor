import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { CodeBrowser } from '@visor/editor/browser/CodeBrowser';
import type { CodeViewSearch } from '@visor/editor/browser/search';
import { EditorHostContext } from '@visor/editor/host';
import { codeDirectoriesOptions } from '@visor/editor/queries';
import { IconButton } from '@visor/ui/controls/controls';
import { NavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { Menu } from 'lucide-react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-preference';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { LeaderKeys } from '~/web/vim/LeaderKeys';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { editorHost, preloadEditorHost } from './editor-host';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

const App = () => {
  const directories = useQuery(codeDirectoriesOptions);

  const [search, setSearch] = useState<CodeViewSearch>(() => {
    const file = new URLSearchParams(location.search).get('file');

    const git = new URLSearchParams(location.search).has('git') ? { git: 'changes' as const } : {};

    return { ...(file ? { file } : {}), ...git };
  });

  const isMobile = useIsMobile();

  return (
    <NavigationSheet
      value={
        isMobile && (
          <IconButton label="Open navigation">
            <Menu size={20} aria-hidden="true" />
          </IconButton>
        )
      }
    >
      <CodeBrowser
        search={search}
        navigate={(change) => setSearch((previous) => ({ ...previous, ...change }))}
        directory={directories.data?.[0]?.path}
        directories={directories}
        close={() => {}}
        docked={false}
        closeDocked={() => {}}
      />
    </NavigationSheet>
  );
};

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;flex-direction:column;height:100vh';

const viewport = document.createElement('meta');

document.head.append(viewport);
viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';

const vim = new URLSearchParams(location.search).has('vim');

if (vim) {
  setVimMode(true);
}

const VimKeys = () => {
  useVimNavigation();

  return <LeaderKeys />;
};

const router = createRouter({
  routeTree: createRootRoute({
    component: () => (
      <>
        <App />
        {vim && <VimKeys />}
      </>
    ),
  }),
  history: createMemoryHistory({ initialEntries: ['/code'] }),
});

await router.load();
await preloadEditorHost();
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <EditorHostContext value={editorHost}>
        <RouterProvider router={router} />
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
