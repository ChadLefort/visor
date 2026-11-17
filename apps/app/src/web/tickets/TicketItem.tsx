import { useQueryClient } from '@tanstack/react-query';
import { stageNameOf, type Ticket } from '@visor/shared/types';
import { GitBranch } from 'lucide-react';
import { type ReactNode } from 'react';

import { ticketLinksOptions } from '@/web/ci/queries';
import { ConversationRow } from '@/web/conversation-actions/ConversationRow';
import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { RowMarks } from '@/web/conversation-list/RowMarks';
import { orchestratorReason, runOfLabel } from '@/web/orchestration/runs';

import { ticketMenuSections } from './ticket-menu';

type TicketItemProps = {
  ticket: Ticket;
  selected: boolean;
  onSelect: (key: string) => void;
  /** Shown above the row's own lines, like a search result's project. */
  lead?: ReactNode;
  /** A control at the row's end, like Snoozed's Unsnooze. */
  trailing?: ReactNode;
  /** A line under the row's own, like why what it opens didn't open. */
  notice?: ReactNode;
};

const ticketLabel = (ticket: Ticket) => (ticket.source === 'local' ? 'Local task' : ticket.key);

// What a ticket that split its work waits on, else its stage.
const stageLabel = (ticket: Ticket) =>
  orchestratorReason(ticket) ??
  (ticket.unseenCompletion ? 'Finished' : stageNameOf(ticket, ticket.stage));

export const TicketItem = ({
  ticket,
  selected,
  onSelect,
  lead,
  trailing,
  notice,
}: TicketItemProps) => {
  const client = useQueryClient();

  return (
    <ConversationRow
      ticket={ticket}
      selected={selected}
      onSelect={onSelect}
      textValue={[ticketLabel(ticket), ticket.summary, stageLabel(ticket), runOfLabel(ticket)]
        .filter(Boolean)
        .join(', ')}
      menu={(actions) =>
        ticketMenuSections({
          ticket,
          onOpen: () => onSelect(ticket.key),
          readLinks: () => client.fetchQuery(ticketLinksOptions(ticket)),
          pin: actions.pin,
          snooze: actions.snoozeItem,
          archive: actions.archiveItem,
          onRemove: () => actions.setRemoving(true),
        })
      }
      lead={lead}
      trailing={trailing}
      notice={notice}
    >
      <ConversationRowContent
        header={
          <>
            <span className="mono">{ticketLabel(ticket)}</span>
            <RowMarks item={ticket} status={ticket.status} />
          </>
        }
        summary={ticket.summary}
        detail={
          <>
            {!ticket.unseenCompletion && <GitBranch size={15} />}
            {stageLabel(ticket)}
          </>
        }
      />
    </ConversationRow>
  );
};
