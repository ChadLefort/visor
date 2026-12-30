import { QueryClient } from '@tanstack/react-query';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';

import { renderEditorPage } from '@visor/editor/testing/file-editor/editor-host.fixture.tsx';
import { FileEditorPage } from '@visor/editor/testing/file-editor/FileEditorPage.fixture.tsx';
import { useCommands } from '@visor/ui/commands/registry';
import { MacHostContext } from '@visor/ui/responsive/mac-host';
import { FileSearch } from 'lucide-react';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { recordingPhone } from '~/web/phone-host/phone-host.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { sendToConversation } from './ask-agent';
import { editorHost } from './editor-host';
import { phoneEditor } from './phone-editor';
import { SnippetChips } from './SnippetChips';

const asked = new URLSearchParams(location.search);
const client = new QueryClient();

setVimMode(asked.get('vim') !== 'off');

const conversation = (key: string, summary: string) => ({
  key,
  summary,
  status: 'waiting',
  workspace: '/repo',
  repository: '/repo',
});

const setConversations = (tickets: unknown[]) =>
  client.setQueryData(DASHBOARD_KEY, { tickets, chats: [] });

setConversations([conversation('DEMO-1', 'Fix the thing')]);

Object.assign(window, {
  vimOff: () => setVimMode(false),
  noConversations: () => setConversations([]),
  withComments: (fields: Record<string, unknown>) =>
    setConversations([{ ...conversation('DEMO-1', 'Fix the thing'), ...fields }]),
  sendWaiting: () =>
    sendToConversation(client, '/repo', { key: 'DEMO-1', summary: 'Fix the thing' }, ''),
  twoConversations: () =>
    setConversations([
      conversation('DEMO-1', 'Fix the thing'),
      conversation('DEMO-2', 'And the other'),
    ]),
});

const FindFiles = () => {
  useCommands([
    {
      id: 'find-files',
      label: 'Find files',
      icon: FileSearch,
      keys: 'app.find-files',
      run: () => {},
    },
  ]);

  return null;
};

const { told: toPhone, host: phoneHost } = recordingPhone();
const phone = asked.has('phone');

if (phone) {
  document.documentElement.setAttribute('data-phone-host', '');
}

Object.assign(window, { toPhone });

const host = phone
  ? {
      ...editorHost,
      surface: phoneEditor(client, () => {}, { inlineComments: asked.has('mac'), host: phoneHost })
        .surface,
    }
  : editorHost;

renderEditorPage(
  <PreferencesProvider>
    <MacHostContext value={asked.has('mac')}>
      <FileEditorPage client={client} host={host}>
        <SnippetChips folder="/repo" />
        <LeaderKeys />
        <FindFiles />
      </FileEditorPage>
    </MacHostContext>
  </PreferencesProvider>,
);
