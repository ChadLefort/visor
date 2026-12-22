import type { Ticket } from '@visor/shared/chats/ticket';
import { chatOffer } from '@visor/shared/link-picker/offer';

import { useTodos } from '../backend/live';
import { LinkSearch } from '../link-picker/LinkSearch';
import { useChatLinks } from './useChatLinks';

type ChatLinksProps = { ticket: Ticket; onLeave: () => void };

export const ChatLinks = ({ ticket, onLeave }: ChatLinksProps) => {
  const { linked, change } = useChatLinks(ticket);

  return (
    <LinkSearch
      about={ticket.summary}
      offer={chatOffer(useTodos())}
      linked={linked}
      onLink={(choice) => change(choice, true)}
      onUnlink={(choice) => change(choice, false)}
      onLeave={onLeave}
    />
  );
};
