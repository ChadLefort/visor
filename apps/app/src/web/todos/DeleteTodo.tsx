import type { Todo } from '@visor/shared/todos/todo-list';
import { IconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useDeleteTodo } from './hooks';

type DeleteTodoDialogProps = {
  todo: Todo;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

export const DeleteTodoDialog: FC<DeleteTodoDialogProps> = ({
  todo,
  isOpen,
  onOpenChange,
  onDeleted,
}) => {
  const actions = useDeleteTodo(todo.id, onDeleted);

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title="Delete this todo?"
      confirmLabel="Delete todo"
      pendingLabel="Deleting…"
      pending={actions.pending}
      error={actions.error}
      onConfirm={() => {
        actions.mutate({ revision: todo.revision });
      }}
    >
      <p>
        The todo will be removed. Linked conversations, local tasks and agent schedules are kept;
        its scheduled runs skip from now on.
      </p>
    </ConfirmDialog>
  );
};

type DeleteTodoProps = { todo: Todo; onDeleted: () => void };

export const DeleteTodo: FC<DeleteTodoProps> = ({ todo, onDeleted }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <IconButton label="Delete todo" onPress={() => setOpen(true)}>
        <Trash2 size={17} />
      </IconButton>
      <DeleteTodoDialog todo={todo} isOpen={open} onOpenChange={setOpen} onDeleted={onDeleted} />
    </>
  );
};
