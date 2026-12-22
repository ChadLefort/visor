import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { ARCHIVED_MAX } from '@visor/shared/chats/archive';
import { TicketSchema } from '@visor/shared/chats/ticket';
import * as z from 'zod/mini';

import { answerQuery } from '../backend/useRead';
import { useChat } from '../screen/store';
import { ChatMark } from '../sidebar/ChatRow';
import { Picker } from './Picker';

const ArchivedSchema = z.object({ items: z.array(TicketSchema) });

export const ArchivedChats = () => {
  const { chats } = useApp();
  const openChat = useChat((state) => state.openChat);

  const { data, error, isPending } = useQuery({
    ...answerQuery(chats, {
      path: withQuery(API_PATHS.archived, { limit: String(ARCHIVED_MAX) }),
      schema: ArchivedSchema,
    }),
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
