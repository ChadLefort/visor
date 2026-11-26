import type { Todo } from '@visor/shared/todo-list';
import { ToggleIconButton } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { FormModal } from '@visor/ui/FormModal';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Maximize2, Minimize2 } from 'lucide-react';
import { type FC, useState } from 'react';

import { DeleteTodo } from './DeleteTodo';
import { TodoAgent } from './TodoAgent';
import { CompletionStatus, TodoCompletion } from './TodoCompletion';
import { TodoNotes, TodoProperties, TodoTitle } from './TodoEditorFields';
import { TodoLinks } from './TodoLinks';
import { TodoStartBar, TodoStartGo } from './TodoStartBar';
import { useTodoForm } from './useTodoForm';
import './assets/todos.css';

type TodoEditorProps = {
  /** An existing todo; without one the dialog creates a todo. */
  todo?: Todo;
  onClose: () => void;
  onSelect?: (key: string) => void;
};

export const TodoEditor: FC<TodoEditorProps> = ({ todo, onClose, onSelect }) => {
  const draft = useTodoForm(todo, onClose);
  const [status, setStatus] = useState('');
  // Focus fills the window for writing, as an expanded diff does, and opens at the default size.
  const [focus, setFocus] = useState(false);
  const saveLabel = todo ? 'Save' : 'Add todo';
  const mobile = useIsMobile();
  const startable = todo && !todo.completedAt;

  const open = (key: string) => {
    onClose();
    onSelect?.(key);
  };

  return (
    <FormModal
      title={todo ? 'Todo' : 'New todo'}
      className={focus ? 'item-modal todo-modal todo-modal-focus' : 'item-modal todo-modal'}
      form={draft.form}
      pending={draft.pending}
      canSave={draft.saving.canSave}
      saveLabel={saveLabel}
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
      actions={
        <>
          {mobile && startable && (
            <TodoStartGo
              draft={draft}
              todo={todo}
              onStarted={onClose}
              onSelect={(key) => onSelect?.(key)}
            />
          )}
          <ToggleIconButton
            className="todo-focus"
            label={focus ? 'Exit focus todo' : 'Focus todo'}
            isSelected={focus}
            onPress={(event) => morph(event.target.closest('.form-modal'), () => setFocus(!focus))}
          >
            {focus ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </ToggleIconButton>
        </>
      }
      onClose={onClose}
    >
      <div className="todo-main">
        <TodoNotes draft={draft} isNew={!todo} />
        {todo && <TodoAgent todo={todo} />}
      </div>
      <aside className="todo-side" aria-label="Todo details">
        <TodoProperties draft={draft} />
        <TodoLinks draft={draft} todo={todo} onOpen={onSelect && open} />
        {startable && (
          <>
            <TodoStartBar draft={draft} todo={todo} folded={mobile} />
            {!mobile && (
              <TodoStartGo
                draft={draft}
                todo={todo}
                onStarted={onClose}
                onSelect={(key) => onSelect?.(key)}
              />
            )}
          </>
        )}
      </aside>
    </FormModal>
  );
};
