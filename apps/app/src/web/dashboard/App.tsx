import type { QueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { createEditorNavigation } from '@visor/editor/file-editor/file-opener';
import { EditorHostContext } from '@visor/editor/host';
import { useState } from 'react';

import { AuthGate } from '@/web/auth/AuthGate';
import { editorHost, sessionAgent } from '@/web/code/editor-host';
import { openConversation } from '@/web/code/open-conversation';
import { SetupGate } from '@/web/setup/SetupGate';
import { WorkspaceLoading } from '@/web/shell/WorkspaceLoading';

import { Workspace } from './Workspace';

// The editor can't route, so the app shows the conversation a comment was just sent to.
const useEditorHost = () => {
  const navigate = useNavigate();
  const [navigation] = useState(createEditorNavigation);

  return {
    ...editorHost,
    navigation,
    agent: (client: QueryClient, folder: string) =>
      sessionAgent(client, folder, (key) => openConversation(navigate, client, key)),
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
