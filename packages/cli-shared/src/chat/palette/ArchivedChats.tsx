import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { ARCHIVED_MAX } from '@visor/shared/chats/archive';

import { answerQuery } from '../backend/useRead';
import { useChat } from '../screen/store';
import { ChatMark } from '../sidebar/ChatMark';
import { archivedAnswer } from './archived';

export const ArchivedChats = () => {
  const { chats } = useApp();
  const openChat = useChat((state) => state.openChat);

  const { data, error, isPending } = useQuery({
    ...answerQuery(chats, archivedAnswer({ limit: String(ARCHIVED_MAX) })),
  });

  const empty = isPending ? 'Reading the archived chats...' : 'Nothing is archived.';

  return (
    <Picker
      title="Archived chats"
      about="Open one to read it or bring it back"
      wide
      empty={error ? error.message : empty}
      items={(data?.items ?? []).map((ticket) => ({
        id: ticket.key,
        label: ticket.summary,
        mark: <ChatMark ticket={ticket} />,
        also: `${ticket.key} ${ticket.branch ?? ''}`,
        run: () => openChat(ticket.key),
      }))}
    />
  );
};
