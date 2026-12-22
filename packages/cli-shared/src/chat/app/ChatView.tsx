import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useEffect, useState } from 'react';

import { useLiveDashboard } from '../backend/live';
import { OpenViewProvider } from '../backend/useOpenLink';
import { PaneKeysProvider } from '../keys/keys';
import { keepChoices, readChoices } from '../screen/keep-choices';
import { keepDrafts } from '../screen/keep-drafts';
import { ChatStoreProvider, createChatStore } from '../screen/store';
import { useChatPlace } from '../sidebar/place';
import { ChatScreen } from './ChatScreen';

type ChatViewProps = {
  chat?: string;
  onBack?: () => void;
};

const LEFT_NOTE =
  'Your chats keep running in Visor. `visor chat --continue` picks up the last one.';

export const ChatView = ({ chat, onBack }: ChatViewProps) => {
  const exit = useExit();
  const [store] = useState(() => createChatStore({ key: chat, ...readChoices() }));
  const { dashboard, connection } = useLiveDashboard();
  const place = useChatPlace();
  const { toast } = useToast();
  const vim = dashboard?.vim ?? false;

  useEffect(() => store.getState().setVim(vim), [store, vim]);

  useEffect(
    () =>
      keepDrafts(store, (error) =>
        toast(`Your drafts can't be saved: ${errorMessage(error)}`, 'error'),
      ),
    [store, toast],
  );

  useEffect(
    () =>
      keepChoices(store, (error) =>
        toast(`Your choice can't be saved: ${errorMessage(error)}`, 'error'),
      ),
    [store, toast],
  );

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
        <OpenViewProvider value={store.getState().openPage}>
          <ChatScreen dashboard={dashboard} connection={connection} place={place} leave={leave} />
        </OpenViewProvider>
      </PaneKeysProvider>
    </ChatStoreProvider>
  );
};
