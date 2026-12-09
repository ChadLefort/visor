import { useQueryClient } from '@tanstack/react-query';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import type { FC, ReactNode } from 'react';

import { snapshotKey } from '~/web/data/query-keys';

import { removeName, removeTitle } from './remove-name';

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
      <p>
        Visor stops and {isChat(ticket) ? `“${ticket.summary}”` : removeName(ticket)} leaves the
        list. Its artifacts are deleted. Its files, worktree and branch stay on disk
        {ticket.source === 'jira' ? ', and Jira is not changed' : ''}.
      </p>
      {children}
    </ConfirmDialog>
  );
};
