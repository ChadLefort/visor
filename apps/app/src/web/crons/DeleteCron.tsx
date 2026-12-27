import type { Cron } from '@visor/shared/crons/crons';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useCronAction } from './hooks';

type DeleteCronDialogProps = {
  cron: Cron;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

export const DeleteCronDialog: FC<DeleteCronDialogProps> = ({
  cron,
  isOpen,
  onOpenChange,
  onDeleted,
}) => {
  const actions = useCronAction();

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        actions.reset();
        onOpenChange(open);
      }}
      title="Delete cron?"
      confirmLabel="Delete cron"
      pendingLabel="Deleting..."
      pending={actions.pending}
      error={actions.error}
      onConfirm={() => {
        actions.submit({ action: 'delete', id: cron.id }, () => {
          onOpenChange(false);
          onDeleted?.();
        });
      }}
    >
      <p>Delete “{cron.name}”? It stops running; chats it already started stay in Chat.</p>
    </ConfirmDialog>
  );
};

type DeleteCronProps = { cron: Cron; isDisabled: boolean; onDeleted?: () => void };

export const DeleteCron: FC<DeleteCronProps> = ({ cron, isDisabled, onDeleted }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        className="button button-quiet"
        aria-label={`Delete ${cron.name}`}
        isDisabled={isDisabled}
        onPress={() => setOpen(true)}
      >
        <Trash2 size={16} />
        Delete
      </Button>
      <DeleteCronDialog cron={cron} isOpen={open} onOpenChange={setOpen} onDeleted={onDeleted} />
    </>
  );
};
