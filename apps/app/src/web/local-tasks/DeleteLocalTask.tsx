import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import { IconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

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
          isDisabled={actions.isPending}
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
        pending={actions.isPending}
        error={actions.error}
        confirmDisabled={changed}
        onConfirm={() => {
          actions.mutate({ revision });
        }}
      >
        <p>Remove “{task.title}” from the sidebar? Running work stops; the worktree is kept.</p>
        {changed && (
          <ErrorNotice>The task changed. Cancel and review it before deleting.</ErrorNotice>
        )}
      </ConfirmDialog>
    </>
  );
};
