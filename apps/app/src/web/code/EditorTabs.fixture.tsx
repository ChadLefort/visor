import { QueryClient } from '@tanstack/react-query';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';

import { renderEditorPage } from '@visor/editor/testing/file-editor/editor-host.fixture.tsx';
import { EditorTabsPage } from '@visor/editor/testing/tabs/EditorTabsPage.fixture.tsx';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { recordingPhone } from '~/web/phone-host/phone-host.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { editorHost } from './editor-host';
import { phoneEditor } from './phone-editor';

setVimMode(true);

const client = new QueryClient();
const { told: toPhone, win, host: phoneHost } = recordingPhone();
const phone = new URLSearchParams(location.search).has('phone');
const hosted = phoneEditor(client, () => {}, { inlineComments: false, host: phoneHost });

if (phone) {
  hosted.serve();
}

Object.assign(window, { toPhone, phoneTabMethods: win.visorPhone });

const host = phone ? { ...editorHost, surface: hosted.surface } : editorHost;

renderEditorPage(
  <PreferencesProvider>
    <EditorTabsPage client={client} host={host}>
      <LeaderKeys />
    </EditorTabsPage>
  </PreferencesProvider>,
);
