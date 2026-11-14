import { useQueryClient } from '@tanstack/react-query';
import { isChat, type Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import type { FC } from 'react';

import { snapshotKey } from '@/web/data/query-keys';

import { useTicketAction } from './ticket-actions';

type RemoveTicketProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (key: string) => void;
};

export const RemoveTicket: FC<RemoveTicketProps> = ({
  ticket,
  isOpen,
  onOpenChange,
  onRemoved,
}) => {
  const client = useQueryClient();
  const action = useTicketAction(ticket.key);

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Remove ${isChat(ticket) ? 'this chat' : ticket.key}?`}
      confirmLabel="Remove"
      pendingLabel="Removing..."
      pending={action.isPending}
      error={action.error}
      onConfirm={() =>
        action.mutate(
          { action: 'remove' },
          {
            onSuccess: () => {
              client.removeQueries({ queryKey: snapshotKey(ticket.key) });
              onOpenChange(false);
              onRemoved?.(ticket.key);
            },
          },
        )
      }
    >
      <p>
        Visor stops and {isChat(ticket) ? `“${ticket.summary}”` : ticket.key} leaves the list. Its
        artifacts are deleted. Its files, worktree and branch stay on disk
        {ticket.source === 'jira' ? ', and Jira is not changed' : ''}.
      </p>
    </ConfirmDialog>
  );
};
