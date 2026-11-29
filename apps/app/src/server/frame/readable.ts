import { isGeneralChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';

export const frameReadable = (
  item: Parameters<typeof isGeneralChat>[0] & Pick<Ticket, 'container'>,
) => isGeneralChat(item) && !item.container;
