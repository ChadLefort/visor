import { CHAT_FILTERS as SHARED, keepsChat } from '@visor/shared/chats/chat-filters';
import type { ChatFilter } from '@visor/shared/chats/chat-filters';
import type { Ticket } from '@visor/shared/chats/ticket';

import type { FilterDef } from '~/web/shared/filters/filters';

const def = (filter: ChatFilter): FilterDef<Ticket> => ({
  id: filter.id,
  label: filter.label,
  group: filter.group,
  test: (chat) => keepsChat(filter, chat),
});

const { working, yours, cron, discord, voice, heartbeat, memory, agent, linked } = SHARED;

export const CHAT_FILTERS = [working, yours, cron, discord, voice, heartbeat, memory, agent].map(
  def,
);

// Project chats can link a ticket or pull request; crons, memory reviews and Visor start them on
// their own.
export const PROJECT_CHAT_FILTERS = [working, linked, yours, cron, memory, agent].map(def);
