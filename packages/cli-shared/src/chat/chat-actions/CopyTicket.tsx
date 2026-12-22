import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketCopies } from '@visor/shared/chats/ticket-copies';

import { useExternalLinks } from '../links/useWorkState';
import { Picker } from '../palette/Picker';

type CopyTicketProps = { ticket: Ticket; onLeave: () => void };

export const CopyTicket = ({ ticket, onLeave }: CopyTicketProps) => {
  const copy = useCopy();
  const jira = useExternalLinks(ticket.key, ticket.source === 'jira')?.jira;

  return (
    <Picker
      title="Copy"
      about={ticket.summary}
      searchable={false}
      empty=""
      onLeave={onLeave}
      items={ticketCopies(ticket).flatMap((item) => {
        const link = jira?.state === 'available' ? jira.url : undefined;
        const text = item.what === 'ticket-link' ? link : item.text;

        return text
          ? [
              {
                id: item.id,
                label: item.label,
                run: () => {
                  copy(text);
                  onLeave();
                },
              },
            ]
          : [];
      })}
    />
  );
};
