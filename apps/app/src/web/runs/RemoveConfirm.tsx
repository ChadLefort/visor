import { useQueryClient } from '@tanstack/react-query';
import { removeNote, removeTitle } from '@visor/shared/chats/removal';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import type { ConfirmAction } from '@visor/ui/dialogs/ConfirmDialog';
import type { FC, ReactNode } from 'react';

import { snapshotKey } from '~/web/data/query-keys';

export type RemoveTicketProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (key: string) => void;
};

type RemoveConfirmProps = RemoveTicketProps & {
  action: ConfirmAction;
  confirmDisabled?: boolean;
  remove: (removed: () => void) => void;
  children?: ReactNode;
};

export const RemoveConfirm: FC<RemoveConfirmProps> = ({
  ticket,
  isOpen,
  onOpenChange,
  onRemoved,
  action,
  confirmDisabled,
  remove,
  children,
}) => {
  const client = useQueryClient();

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Remove ${removeTitle(ticket)}?`}
      confirmLabel="Remove"
      pendingLabel="Removing..."
      action={action}
      confirmDisabled={confirmDisabled}
      onConfirm={() =>
        remove(() => {
          client.removeQueries({ queryKey: snapshotKey(ticket.key) });
          onOpenChange(false);
          onRemoved?.(ticket.key);
        })
      }
    >
      <p>{removeNote(ticket)}</p>
      {children}
    </ConfirmDialog>
  );
};
