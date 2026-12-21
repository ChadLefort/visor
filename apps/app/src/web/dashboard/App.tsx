import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { createEditorNavigation } from '@visor/editor/file-editor/file-opener';
import { EditorHostContext } from '@visor/editor/host';
import { useState } from 'react';

import { AuthGate } from '~/web/auth/AuthGate';
import { editorHost, sessionAgent } from '~/web/code/editor-host';
import { openConversation } from '~/web/code/open-conversation';
import { phoneEditor } from '~/web/code/phone-editor';
import { useServedInPhone } from '~/web/phone-host/phone-host';
import { SetupGate } from '~/web/setup/SetupGate';
import { WorkspaceLoading } from '~/web/shell/WorkspaceLoading';

import { Workspace } from './Workspace';

// The editor can't route, so the app shows the conversation a comment was just sent to. In the
// iPhone app, its own sheets draw and write comments and its title lists the open files.
const useEditorHost = () => {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [navigation] = useState(createEditorNavigation);

  const [hosted] = useState(() =>
    phoneEditor(
      client,
      (line) => void navigate({ to: '/code', search: (previous) => ({ ...previous, line }) }),
      undefined,
      {
        folder: (folder, file) =>
          void navigate({
            to: '/code',
            search: (previous) => ({ ...previous, folder, file, line: undefined }),
            replace: true,
          }),
        file: (file) =>
          void navigate({
            to: '/code',
            search: (previous) => ({ ...previous, file, line: undefined }),
            replace: true,
          }),
      },
    ),
  );

  const phone = useServedInPhone(hosted);

  return {
    ...editorHost,
    navigation,
    agent: (agentClient: QueryClient, directory: string) =>
      sessionAgent(agentClient, directory, (key) => openConversation(navigate, agentClient, key)),
    ...(phone ? { surface: hosted.surface } : {}),
  };
};

const loading = <WorkspaceLoading label="Connecting to Visor" />;

export const App = () => {
  const host = useEditorHost();

  return (
    <AuthGate pending={loading}>
      {(session) => (
        <SetupGate pending={loading}>
          <EditorHostContext value={host}>
            <Workspace canLogout={session.authenticated && session.requiresAuth} />
          </EditorHostContext>
        </SetupGate>
      )}
    </AuthGate>
  );
};
