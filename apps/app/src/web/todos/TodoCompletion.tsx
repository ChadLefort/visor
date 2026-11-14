import type { Todo } from '@visor/shared/todo-list';
import { toast } from '@visor/ui/toast';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';

import { useTodoActions } from './hooks';
import './assets/todos.css';

type TodoCompletionProps = {
  todo: Todo;
  onChanged?: (todo: Todo) => void;
  /** Says what changed, for a `CompletionStatus` that outlives the row, which may move away. */
  onStatus: (message: string) => void;
};

export const TodoCompletion: FC<TodoCompletionProps> = ({ todo, onChanged, onStatus }) => {
  const actions = useTodoActions(todo.id);

  const change = (completed: boolean) => {
    if (actions.pending) return;

    onStatus('');
    actions.mutate(
      { action: completed ? 'complete' : 'reopen', input: { revision: todo.revision } },
      {
        onSuccess: (result) => {
          onChanged?.(result);
          onStatus(
            completed && todo.repeat
              ? 'Occurrence completed. The next one is added.'
              : completed
                ? 'To-do completed.'
                : 'To-do reopened.',
          );
        },
        // The box goes back, so ticking it again tries again.
        onError: (error) =>
          toast.error(`Couldn't ${completed ? 'complete' : 'reopen'} ${todo.title}`, { error }),
      },
    );
  };

  return (
    <div className="todo-completion">
      <CheckboxField
        aria-label={`${todo.completedAt ? 'Reopen' : 'Complete'} ${todo.title}`}
        isSelected={Boolean(todo.completedAt)}
        onChange={change}
        isDisabled={actions.pending}
      >
        <CheckboxButton className="icon-button todo-check">
          <span className="todo-check-box" aria-hidden="true">
            <Check size={18} />
          </span>
        </CheckboxButton>
      </CheckboxField>
    </div>
  );
};

/** The last completion's message, on its own line, in a live region that's always there. */
export const CompletionStatus: FC<{ message: string }> = ({ message }) => (
  <p className="todo-completion-status" role="status">
    {message}
  </p>
);
