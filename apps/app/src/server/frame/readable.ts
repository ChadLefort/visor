import { isGeneralChat, type Ticket } from '@visor/shared/types';

/** A chat outside every project and sandbox, whose conversation the frame may show read only. */
export const frameReadable = (
  item: Parameters<typeof isGeneralChat>[0] & Pick<Ticket, 'container'>,
) => isGeneralChat(item) && !item.container;
