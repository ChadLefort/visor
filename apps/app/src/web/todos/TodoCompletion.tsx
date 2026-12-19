import type { Todo } from '@visor/shared/todos/todo-list';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';

import { useTodoCompletion } from './hooks';
import './assets/todos.css';

type TodoCompletionProps = {
  todo: Todo;
  onChanged?: (todo: Todo) => void;
  onStatus: (message: string) => void;
};

export const TodoCompletion: FC<TodoCompletionProps> = ({ todo, ...reports }) => {
  const { change, pending } = useTodoCompletion(reports);

  return (
    <div className="todo-completion">
      <CheckboxField
        aria-label={`${todo.completedAt ? 'Reopen' : 'Complete'} ${todo.title}`}
        isSelected={Boolean(todo.completedAt)}
        onChange={(completed) => change(todo, completed)}
        isDisabled={pending}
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

export const CompletionStatus: FC<{ message: string }> = ({ message }) => (
  <p className="todo-completion-status" role="status">
    {message}
  </p>
);
