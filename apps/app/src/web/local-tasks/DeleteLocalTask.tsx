import { deleteTaskNote, TASK_CHANGED } from '@visor/shared/chats/removal';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useState } from 'react';
import type { FC } from 'react';

import { useDeleteLocalTask } from './hooks';

type DeleteLocalTaskProps = {
  task: LocalTask;
  onDeleted?: (id: string) => void;
  onOpenChange: (open: boolean) => void;
};

export const DeleteLocalTask: FC<DeleteLocalTaskProps> = ({ task, onDeleted, onOpenChange }) => {
  const [revision] = useState(task.revision);
  const changed = revision !== task.revision;

  const actions = useDeleteLocalTask(task.id, (id) => {
    onOpenChange(false);
    onDeleted?.(id);
  });

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={onOpenChange}
      title="Delete local task?"
      confirmLabel="Delete local task"
      pendingLabel="Deleting..."
      action={actions}
      confirmDisabled={changed}
      onConfirm={() => actions.mutate({ revision })}
    >
      <p>{deleteTaskNote(task)}</p>
      {changed && <ErrorNotice>{TASK_CHANGED}</ErrorNotice>}
    </ConfirmDialog>
  );
};
