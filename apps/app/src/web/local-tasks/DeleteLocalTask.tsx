import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { IconButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Trash2 } from 'lucide-react';
import { type FC, useState } from 'react';

import { useDeleteLocalTask } from './hooks';
import './assets/delete-task.css';

type DeleteLocalTaskProps = {
  task: LocalTask;
  onDeleted?: (id: string) => void;
  hideTrigger?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

const useDeleteDialog = ({
  task,
  onDeleted,
  isOpen,
  onOpenChange,
}: Omit<DeleteLocalTaskProps, 'hideTrigger'>) => {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(task.revision);
  const visible = isOpen ?? open;
  const [wasVisible, setWasVisible] = useState(visible);

  // A parent can open the dialog directly, so it reads the task's revision on every open.
  if (visible !== wasVisible) {
    setWasVisible(visible);

    if (visible) setRevision(task.revision);
  }

  const actions = useDeleteLocalTask(task.id, (id) => {
    setOpen(false);
    onOpenChange?.(false);
    onDeleted?.(id);
  });

  const changeOpen = (next: boolean) => {
    if (next) actions.reset();

    setOpen(next);
    onOpenChange?.(next);
  };

  return { actions, changeOpen, revision, visible, changed: revision !== task.revision };
};

export const DeleteLocalTask: FC<DeleteLocalTaskProps> = ({
  task,
  onDeleted,
  hideTrigger = false,
  isOpen,
  onOpenChange,
}) => {
  const { actions, changeOpen, revision, visible, changed } = useDeleteDialog({
    task,
    onDeleted,
    isOpen,
    onOpenChange,
  });

  return (
    <>
      {!hideTrigger && (
        <IconButton
          label={`Delete local task: ${task.title}`}
          className="task-delete-trigger"
          onPress={() => changeOpen(true)}
          isDisabled={actions.pending}
        >
          <Trash2 size={18} />
        </IconButton>
      )}
      <ConfirmDialog
        isOpen={visible}
        onOpenChange={changeOpen}
        title="Delete local task?"
        confirmLabel="Delete local task"
        pendingLabel="Deleting..."
        pending={actions.pending}
        error={actions.error}
        confirmDisabled={changed}
        onConfirm={() => {
          actions.mutate({ revision: revision });
        }}
      >
        <p>
          Remove “{task.title}” from the Board and sidebar? Running work stops; the worktree is
          kept.
        </p>
        {changed && (
          <ErrorNotice>The task changed. Cancel and review it before deleting.</ErrorNotice>
        )}
      </ConfirmDialog>
    </>
  );
};
