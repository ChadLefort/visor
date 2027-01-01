import { useQueryClient } from '@tanstack/react-query';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Project } from '@visor/shared/projects/projects';
import { orchestratorReason, runOfLabel } from '@visor/shared/workflow/runs';
import type { ReactNode } from 'react';

import { RowProject } from '~/web/chats/projects/RowProject';
import { ticketLinksOptions } from '~/web/ci/queries';
import { ConversationRow } from '~/web/conversation-actions/ConversationRow';
import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { rowKey } from '~/web/conversation-list/row-key';
import { RowStatus, RowVm } from '~/web/conversation-list/RowStatus';
import { useOpenInPane } from '~/web/panes/picker/useOpenInPane';

import { ticketMenuSections } from './ticket-menu';

type TicketItemProps = {
  ticket: Ticket;
  selected: boolean;
  onSelect: (key: string) => void;
  trailing?: ReactNode;
  notice?: ReactNode;
  project?: Project;
};

const stageLabel = (ticket: Ticket) =>
  orchestratorReason(ticket) ??
  (ticket.unseenCompletion ? 'Finished' : stageNameOf(ticket, ticket.stage));

export const TicketItem = ({
  ticket,
  selected,
  onSelect,
  trailing,
  notice,
  project,
}: TicketItemProps) => {
  const client = useQueryClient();
  const key = rowKey(ticket.key);
  const openInPane = useOpenInPane();

  return (
    <ConversationRow
      ticket={ticket}
      selected={selected}
      onSelect={onSelect}
      textValue={[
        key ?? (ticket.source === 'local' ? 'Local task' : undefined),
        ticket.summary,
        stageLabel(ticket),
        runOfLabel(ticket),
      ]
        .filter(Boolean)
        .join(', ')}
      menu={(actions) =>
        ticketMenuSections({
          ticket,
          onOpen: () => onSelect(ticket.key),
          openInPane: openInPane(ticket.key),
          readLinks: () => client.query(ticketLinksOptions(ticket)),
          pin: actions.pin,
          snooze: actions.snoozeItem,
          archive: actions.archiveItem,
          move: actions.move,
          onRemove: () => actions.setRemoving(true),
        })
      }
      trailing={trailing}
      notice={notice}
    >
      <ConversationRowContent
        mark={<RowStatus item={ticket} status={ticket.status} />}
        title={ticket.summary}
        about={stageLabel(ticket)}
        note={key}
      >
        <RowVm vm={ticket.vm} />
        <RowProject project={project} />
      </ConversationRowContent>
    </ConversationRow>
  );
};
