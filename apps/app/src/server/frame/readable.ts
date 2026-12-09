import { isGeneralChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';

export const frameReadable = (
  item: Parameters<typeof isGeneralChat>[0] & Pick<Ticket, 'container'>,
) => isGeneralChat(item) && !item.container;
