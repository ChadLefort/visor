import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { createEditorNavigation } from '@visor/editor/file-editor/file-opener';
import { EditorHostContext } from '@visor/editor/host';
import { useEffect, useState } from 'react';

import { AuthGate } from '@/web/auth/AuthGate';
import { editorHost, sessionAgent } from '@/web/code/editor-host';
import { openConversation } from '@/web/code/open-conversation';
import { phoneEditor } from '@/web/code/phone-editor';
import { useIsPhoneHost } from '@/web/commands/phone-host';
import { SetupGate } from '@/web/setup/SetupGate';
import { WorkspaceLoading } from '@/web/shell/WorkspaceLoading';

import { Workspace } from './Workspace';

// The editor can't route, so the app shows the conversation a comment was just sent to. In the
// iPhone app, its own sheets draw and write comments and its title lists the open files.
const useEditorHost = () => {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [navigation] = useState(createEditorNavigation);

  // One for the page, since the tabs hand it what they do each time it changes.
  const [hosted] = useState(() =>
    phoneEditor(
      client,
      (line) => void navigate({ to: '/code', search: (previous) => ({ ...previous, line }) }),
    ),
  );

  const phone = useIsPhoneHost();

  useEffect(() => {
    if (phone) hosted.serve();
  }, [phone, hosted]);

  return {
    ...editorHost,
    navigation,
    agent: (agentClient: QueryClient, folder: string) =>
      sessionAgent(agentClient, folder, (key) => openConversation(navigate, agentClient, key)),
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
