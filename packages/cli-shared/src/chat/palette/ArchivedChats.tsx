import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { TicketSchema } from '@visor/shared/chats/ticket';
import * as z from 'zod/mini';

import { useChat } from '../screen/store';
import { ChatMark } from '../sidebar/ChatRow';
import { Picker } from './Picker';

const ArchivedSchema = z.object({ items: z.array(TicketSchema) });

export const ArchivedChats = () => {
  const { chats } = useApp();
  const openChat = useChat((state) => state.openChat);

  const { data, error, isPending } = useQuery({
    queryKey: ['chat', 'archived'],
    queryFn: ({ signal }) =>
      chats.get('/api/conversations/archived?limit=200', ArchivedSchema, signal),
    staleTime: 0,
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
