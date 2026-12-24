import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  useLocation,
  useRouter,
} from '@tanstack/react-router';
import { CodeBrowser } from '@visor/editor/browser/CodeBrowser';
import type { CodeViewSearch } from '@visor/editor/browser/search';
import { EditorHostContext } from '@visor/editor/host';
import { codeDirectoriesOptions } from '@visor/editor/queries';
import { runCommand } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls/controls';
import { NavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Button } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { scrollsSideways } from '~/web/phone-host/hosted-scroll';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { LeaderKeys } from '~/web/vim/LeaderKeys';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { editorHost, preloadEditorHost } from './editor-host';
import { stepRouterHistory } from './hooks';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

Object.assign(window, { runCommand, scrollsSideways });

const params = new URLSearchParams(location.search);
const vim = params.has('vim');
const shell = params.has('shell');

const CodePane = () => {
  const directories = useQuery(codeDirectoriesOptions);
  const currentRouter = useRouter();
  const [historyOps, setHistoryOps] = useState<string[]>([]);

  const [search, setSearch] = useState<CodeViewSearch>(() => {
    const file = params.get('file');
    const git = params.has('git') ? { git: 'changes' as const } : {};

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
      <output data-history-ops hidden>
        {historyOps.join(',')}
      </output>
      <CodeBrowser
        search={search}
        navigate={(change, options) => {
          setHistoryOps((previous) => [...previous, options?.replace ? 'replace' : 'push']);
          setSearch((previous) => ({ ...previous, ...change }));
        }}
        stepHistory={
          shell ? (direction) => stepRouterHistory(currentRouter.history, direction) : undefined
        }
        directory={directories.data?.[0]?.path}
        directories={directories}
        close={() => {}}
        docked={false}
        closeDocked={() => {}}
      />
    </NavigationSheet>
  );
};

const App = () => {
  const pathname = useLocation({ select: (entry) => entry.pathname });

  if (!shell) return <CodePane />;

  return (
    <div style={{ display: 'flex', height: '100vh', minHeight: 0 }}>
      <nav
        id="rail"
        aria-label="App rail"
        {...{ [VIM.pane]: true, [VIM.controls]: true }}
        style={{ width: 64, display: 'flex', flexDirection: 'column', gap: 8, padding: 8 }}
      >
        <Button>Chats</Button>
      </nav>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {pathname === '/chat' ? (
            <section aria-label="Previous chat" style={{ padding: 16 }}>
              <h1>Previous chat</h1>
              <Button>Reply</Button>
            </section>
          ) : (
            <CodePane />
          )}
        </div>
        {pathname === '/code' && (
          <section
            id="docked-terminal"
            aria-label="Terminal"
            {...{ [VIM.pane]: true }}
            style={{ height: 120, padding: 8, borderTop: '1px solid var(--border)' }}
          >
            <Button>Shell</Button>
          </section>
        )}
      </div>
    </div>
  );
};

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;flex-direction:column;height:100vh';

const viewport = document.createElement('meta');

document.head.append(viewport);
viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';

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
  history: createMemoryHistory({
    initialEntries: shell ? ['/chat', '/code'] : ['/code'],
    initialIndex: shell ? 1 : 0,
  }),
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
