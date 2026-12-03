import { useQueryClient } from '@tanstack/react-query';
import { removeTakesRuns } from '@visor/shared/chats/archive';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { snapshotKey } from '~/web/data/query-keys';

import { removeTitle } from './remove-name';
import { RemoveText } from './RemoveText';
import { RemoveWithRuns } from './RemoveWithRuns';
import { useTicketAction } from './ticket-actions';

export type RemoveTicketProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (key: string) => void;
};

const RemoveAlone: FC<RemoveTicketProps> = ({ ticket, isOpen, onOpenChange, onRemoved }) => {
  const client = useQueryClient();
  const action = useTicketAction(ticket.key);

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Remove ${removeTitle(ticket)}?`}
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
      <RemoveText ticket={ticket} />
    </ConfirmDialog>
  );
};

export const RemoveDialog: FC<RemoveTicketProps> = (props) => {
  const takesRuns = useDashboardPart((dashboard) =>
    removeTakesRuns(props.ticket, conversationsOf(dashboard)),
  ).data;

  return takesRuns ? <RemoveWithRuns {...props} /> : <RemoveAlone {...props} />;
};
