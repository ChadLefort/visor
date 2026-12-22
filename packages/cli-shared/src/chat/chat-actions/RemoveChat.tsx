import type { Ticket } from '@visor/shared/chats/ticket';

import { RemovePicker } from './RemovePicker';
import { useRemoval } from './useRemoval';

type RemoveChatProps = { ticket: Ticket; onLeave: () => void };

export const RemoveChat = ({ ticket, onLeave }: RemoveChatProps) => (
  <RemovePicker {...useRemoval(ticket)} onLeave={onLeave} />
);
