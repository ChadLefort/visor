import { useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { snapshotKey } from '~/web/data/query-keys';
import { runsOf } from '~/web/orchestration/fold';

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

/** Remove's confirmation, which asks about the runs of a conversation that split. */
export const RemoveDialog: FC<RemoveTicketProps> = (props) => {
  const here = useDashboardPart((dashboard) => runsOf(dashboard, props.ticket.key).length).data;

  return here || props.ticket.runs?.length ? (
    <RemoveWithRuns {...props} />
  ) : (
    <RemoveAlone {...props} />
  );
};
