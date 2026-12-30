import { QueryClient } from '@tanstack/react-query';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';

import { renderEditorPage } from '@visor/editor/testing/file-editor/editor-host.fixture.tsx';
import { FileReviewPage } from '@visor/editor/testing/file-editor/FileReviewPage.fixture.tsx';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { editorHost } from './editor-host';

const DIRECTORY = '/repo';
const client = new QueryClient();

setVimMode(true);

const conversation = (summary: string, key: string) => ({
  key,
  summary,
  status: 'running',
  workspace: DIRECTORY,
  repository: DIRECTORY,
});

Object.assign(window, {
  setRunning: (summaries: string[]) =>
    client.setQueryData(DASHBOARD_KEY, {
      tickets: summaries.map((summary, index) => conversation(summary, `DEMO-${index}`)),
      chats: [],
    }),
});

renderEditorPage(
  <PreferencesProvider>
    <FileReviewPage client={client} host={editorHost}>
      <LeaderKeys />
    </FileReviewPage>
  </PreferencesProvider>,
);
