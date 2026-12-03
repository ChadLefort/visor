import type { Cron } from '@visor/shared/crons/crons';
import { Button } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useCronAction } from './hooks';

type DeleteCronProps = { cron: Cron; isDisabled: boolean; onDeleted?: () => void };

export const DeleteCron: FC<DeleteCronProps> = ({ cron, isDisabled, onDeleted }) => {
  const actions = useCronAction();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        className="button button-quiet"
        aria-label={`Delete ${cron.name}`}
        isDisabled={isDisabled || actions.pending}
        onPress={() => {
          actions.reset();
          setOpen(true);
        }}
      >
        <Trash2 size={16} />
        Delete
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Delete cron?"
        confirmLabel="Delete cron"
        pendingLabel="Deleting..."
        pending={actions.pending}
        error={actions.error}
        onConfirm={() => {
          actions.submit({ action: 'delete', id: cron.id }, () => {
            setOpen(false);
            onDeleted?.();
          });
        }}
      >
        <p>Delete “{cron.name}”? It stops running; chats it already started stay in Chat.</p>
      </ConfirmDialog>
    </>
  );
};
