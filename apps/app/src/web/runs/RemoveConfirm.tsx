import { useQueryClient } from '@tanstack/react-query';
import { removeNote, removeTitle } from '@visor/shared/chats/removal';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import type { FC, ReactNode } from 'react';

import { snapshotKey } from '~/web/data/query-keys';

export type RemoveTicketProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (key: string) => void;
};

type RemoveConfirmProps = RemoveTicketProps & {
  pending: boolean;
  error: unknown;
  confirmDisabled?: boolean;
  remove: (removed: () => void) => void;
  reset: () => void;
  children?: ReactNode;
};

export const RemoveConfirm: FC<RemoveConfirmProps> = ({
  ticket,
  isOpen,
  onOpenChange,
  onRemoved,
  pending,
  error,
  confirmDisabled,
  remove,
  reset,
  children,
}) => {
  const client = useQueryClient();

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) reset();

        onOpenChange(open);
      }}
      title={`Remove ${removeTitle(ticket)}?`}
      confirmLabel="Remove"
      pendingLabel="Removing..."
      pending={pending}
      error={error}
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
