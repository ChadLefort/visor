import { QueryClient } from '@tanstack/react-query';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';

import { CodeSplitPage } from '@visor/editor/testing/browser/CodeSplitPage.fixture.tsx';
import { renderEditorPage } from '@visor/editor/testing/file-editor/editor-host.fixture.tsx';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { editorHost, preloadEditorHost } from './editor-host';

setVimMode(new URLSearchParams(location.search).get('vim') !== 'off');

await preloadEditorHost();

renderEditorPage(
  <PreferencesProvider>
    <CodeSplitPage client={new QueryClient()} host={editorHost}>
      <LeaderKeys />
    </CodeSplitPage>
  </PreferencesProvider>,
);
