import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useState } from 'react';

import { useLiveDashboard } from '../backend/live';
import { PaneKeysProvider } from '../keys/keys';
import { useChatPlace } from '../start/place';
import { ChatScreen } from './ChatScreen';
import { ChatStoreProvider, createChatStore } from './store';

type ChatViewProps = {
  chat?: string;
  onBack?: () => void;
};

const LEFT_NOTE =
  'Your chats keep running in Visor. `visor chat --continue` picks up the last one.';

export const ChatView = ({ chat, onBack }: ChatViewProps) => {
  const exit = useExit();
  const [store] = useState(() => createChatStore({ key: chat }));
  const { dashboard, connection } = useLiveDashboard();
  const place = useChatPlace();

  const leave = () => {
    if (onBack) return onBack();

    void exit({
      run: async () => {
        console.log(LEFT_NOTE);

        return 0;
      },
    });
  };

  if (!place) return null;

  return (
    <ChatStoreProvider value={store}>
      <PaneKeysProvider>
        <ChatScreen dashboard={dashboard} connection={connection} place={place} leave={leave} />
      </PaneKeysProvider>
    </ChatStoreProvider>
  );
};
