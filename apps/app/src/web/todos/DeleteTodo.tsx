import { DELETE_TODO } from '@visor/shared/todos/start-words';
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
      title={DELETE_TODO.title}
      confirmLabel={DELETE_TODO.confirm}
      pendingLabel="Deleting…"
      pending={actions.pending}
      error={actions.error}
      onConfirm={() => {
        actions.mutate({ revision: todo.revision });
      }}
    >
      <p>{DELETE_TODO.about}</p>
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
