import type { Todo } from '@visor/shared/todo-list';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { IconButton } from '@visor/ui/controls';
import { Trash2 } from 'lucide-react';
import { type FC, useState } from 'react';

import { useDeleteTodo } from './hooks';

type DeleteTodoProps = { todo: Todo; onDeleted: () => void };

export const DeleteTodo: FC<DeleteTodoProps> = ({ todo, onDeleted }) => {
  const [open, setOpen] = useState(false);
  const actions = useDeleteTodo(todo.id, onDeleted);

  return (
    <>
      <IconButton label="Delete to-do" onPress={() => setOpen(true)}>
        <Trash2 size={17} />
      </IconButton>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Delete this to-do?"
        confirmLabel="Delete to-do"
        pendingLabel="Deleting…"
        pending={actions.pending}
        error={actions.error}
        onConfirm={() => {
          actions.mutate({ revision: todo.revision });
        }}
      >
        <p>
          The to-do will be removed. Linked conversations, Board tasks and agent schedules are kept;
          its scheduled runs skip from now on.
        </p>
      </ConfirmDialog>
    </>
  );
};
