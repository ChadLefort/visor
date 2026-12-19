import type { Todo } from '@visor/shared/todos/todo-list';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { Check, PanelRightOpen, RotateCcw, Trash2 } from 'lucide-react';

import { useTodoCompletion } from './hooks';

type TodoMenuProps = {
  onOpen: (id: string) => void;
  onDelete: (todo: Todo) => void;
  onStatus: (message: string) => void;
};

export const useTodoMenu = ({ onOpen, onDelete, onStatus }: TodoMenuProps) => {
  const completion = useTodoCompletion({ onStatus });

  return (todo: Todo): ContextMenuItem[][] => {
    const done = Boolean(todo.completedAt);

    return [
      [
        {
          id: 'open',
          label: 'Open details',
          icon: PanelRightOpen,
          onAction: () => onOpen(todo.id),
        },
        {
          id: done ? 'reopen' : 'complete',
          label: done ? 'Reopen' : 'Complete',
          icon: done ? RotateCcw : Check,
          isDisabled: completion.pending,
          onAction: () => completion.change(todo, !done),
        },
      ],
      [
        {
          id: 'delete',
          label: 'Delete todo',
          icon: Trash2,
          tone: 'danger',
          onAction: () => onDelete(todo),
        },
      ],
    ];
  };
};
