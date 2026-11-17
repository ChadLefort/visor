import type { Todo } from '@visor/shared/todo-list';
import { FormModal } from '@visor/ui/FormModal';
import { type FC, lazy, Suspense, useState } from 'react';

import { DeleteTodo } from './DeleteTodo';
import { TodoAgent } from './TodoAgent';
import { CompletionStatus, TodoCompletion } from './TodoCompletion';
import { TodoNotes, TodoProperties, TodoTitle } from './TodoEditorFields';
import { TodoLinks } from './TodoLinks';
import { useTodoForm } from './useTodoForm';
import './assets/todos.css';

// Start's choices bring the model and workflow pickers, which load once a to-do opens.
const TodoStartBar = lazy(() =>
  import('./TodoStartBar').then((module) => ({ default: module.TodoStartBar })),
);

type TodoEditorProps = {
  /** An existing to-do; without one the dialog creates a to-do. */
  todo?: Todo;
  onClose: () => void;
  onSelect?: (key: string) => void;
};

export const TodoEditor: FC<TodoEditorProps> = ({ todo, onClose, onSelect }) => {
  const draft = useTodoForm(todo, onClose);
  const [status, setStatus] = useState('');

  const open = (key: string) => {
    onClose();
    onSelect?.(key);
  };

  return (
    <FormModal
      title={todo ? 'To-do' : 'New to-do'}
      className="item-modal"
      form={draft.form}
      pending={draft.pending}
      canSave={draft.canSave}
      saveLabel={todo ? 'Save' : 'Add to-do'}
      error={draft.error}
      problem={draft.problem}
      heading={
        <div className="todo-heading">
          <TodoTitle draft={draft} isNew={!todo}>
            {todo && <TodoCompletion todo={todo} onChanged={draft.follow} onStatus={setStatus} />}
          </TodoTitle>
          <CompletionStatus message={status} />
        </div>
      }
      footer={todo && <DeleteTodo todo={todo} onDeleted={onClose} />}
      onClose={onClose}
    >
      <TodoProperties draft={draft} />
      <TodoLinks draft={draft} todo={todo} onOpen={onSelect && open} />
      <TodoNotes draft={draft} isNew={!todo} />
      {todo && !todo.completedAt && (
        <Suspense fallback={null}>
          <TodoStartBar
            draft={draft}
            todo={todo}
            onStarted={onClose}
            onSelect={(key) => onSelect?.(key)}
          />
        </Suspense>
      )}
      {todo && <TodoAgent todo={todo} />}
    </FormModal>
  );
};
