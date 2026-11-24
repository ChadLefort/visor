import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { CodeBrowser } from '@visor/editor/browser/CodeBrowser';
import type { CodeViewSearch } from '@visor/editor/browser/search';
import { EditorHostContext } from '@visor/editor/host';
import { codeFoldersOptions } from '@visor/editor/queries';
import { IconButton } from '@visor/ui/controls';
import { NavigationSheet } from '@visor/ui/navigation-sheet';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Menu } from 'lucide-react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { editorHost, preloadEditorHost } from './editor-host';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

// The whole Code view on the test's backend, its first folder chosen as the route would, with a
// stand-in for the app's navigation sheet on a phone.
const App = () => {
  const folders = useQuery(codeFoldersOptions);

  // `?file` opens on that file, as a link to it would.
  const [search, setSearch] = useState<CodeViewSearch>(() => {
    const file = new URLSearchParams(location.search).get('file');

    return file ? { file } : {};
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
        folder={folders.data?.[0]?.path}
        folders={folders}
        close={() => {}}
        docked={false}
        closeDocked={() => {}}
      />
    </NavigationSheet>
  );
};

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;flex-direction:column;height:100vh';

const viewport = document.head.appendChild(document.createElement('meta'));

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';

await preloadEditorHost();
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <EditorHostContext value={editorHost}>
        <App />
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
