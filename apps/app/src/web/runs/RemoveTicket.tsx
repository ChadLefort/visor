import { useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { type FC, lazy, Suspense } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { snapshotKey } from '@/web/data/query-keys';
import { runsOf } from '@/web/orchestration/fold';

import { removeTitle } from './remove-name';
import { RemoveText } from './RemoveText';
import { useTicketAction } from './ticket-actions';

// Only a conversation that split asks about its runs, so the rest load without that dialog.
const RemoveWithRuns = lazy(() =>
  import('./RemoveWithRuns').then((module) => ({ default: module.RemoveWithRuns })),
);

type RemoveTicketProps = {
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

export const RemoveTicket: FC<RemoveTicketProps> = (props) => {
  const here = useDashboardPart((dashboard) => runsOf(dashboard, props.ticket.key).length).data;

  if (!here && !props.ticket.runs?.length) return <RemoveAlone {...props} />;

  return (
    <Suspense fallback={null}>
      <RemoveWithRuns {...props} />
    </Suspense>
  );
};
