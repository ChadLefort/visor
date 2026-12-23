import type { ChatAbout } from '@visor/cli-shared/app/view';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { OpenViewProvider } from '@visor/cli-shared/navigation/useOpenLink';
import { useEffect, useState } from 'react';

import { useLiveDashboard } from '../backend/live';
import { ChatPopups, PaneKeysProvider } from '../keys/keys';
import { keepChoices, readChoices } from '../screen/keep-choices';
import { keepDrafts } from '../screen/keep-drafts';
import { ChatStoreProvider, createChatStore } from '../screen/store';
import { useChatPlace } from '../sidebar/place';
import { startAbout } from '../start/start-about';
import { ChatScreen } from './ChatScreen';

type ChatViewProps = {
  chat?: string;
  about?: ChatAbout;
  onBack?: () => void;
};

const LEFT_NOTE =
  'Your chats keep running in Visor. `visor chat --continue` picks up the last one.';

export const ChatView = ({ chat, about, onBack }: ChatViewProps) => {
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

  useEffect(() => {
    if (about) startAbout(store, about);
  }, [store, about]);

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
        <ChatPopups>
          <OpenViewProvider value={store.getState().openPage}>
            <ChatScreen dashboard={dashboard} connection={connection} place={place} leave={leave} />
          </OpenViewProvider>
        </ChatPopups>
      </PaneKeysProvider>
    </ChatStoreProvider>
  );
};
