import { Picker } from '@visor/cli-shared/popup/Picker';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import {
  autoTodoWorkflow,
  DEFAULT_TODO_MODEL,
  DELETE_TODO,
  TODO_SYNC_OFF,
  todoInstanceChoices,
} from '@visor/shared/todos/start-words';
import type { TodoDraft } from '@visor/shared/todos/todo-draft';
import type { Todo, TodoStart } from '@visor/shared/todos/todo-list';

import { LinkSearch } from '../link-picker/LinkSearch';
import { ModelChoicePicker } from '../pickers/ModelChoicePicker';
import { ProjectPicker } from '../pickers/ProjectPicker';
import { WorkflowPicker } from '../pickers/WorkflowPicker';
import { PlaceList } from '../runs/PlaceList';
import { useInstances } from '../runs/useInstances';
import { useRunWorkflows } from '../runs/useRunWorkflows';
import { RepeatPicker } from './RepeatPicker';
import { useTodoLinks } from './useTodoLinks';

export type TodoField =
  'project' | 'workflow' | 'model' | 'thinking' | 'instance' | 'repeat' | 'links' | 'delete';

type FieldProps = {
  todo: Todo;
  onChange: (change: Partial<TodoDraft>) => void;
  onLeave: () => void;
};

const LinksPicker = ({ todo, onChange, onLeave }: FieldProps) => {
  const { chats, linked, change } = useTodoLinks(todo);

  const toggle = (choice: LinkChoice, set: boolean) => {
    const changed = change(choice, set);

    if (changed) onChange(changed);
  };

  return (
    <LinkSearch
      about={todo.title}
      offer={{ work: true, pulls: false, events: true, web: true, chats }}
      linked={linked}
      onLink={(choice) => toggle(choice, true)}
      onUnlink={(choice) => toggle(choice, false)}
      onLeave={onLeave}
    />
  );
};

type TodoPlaceProps = Omit<FieldProps, 'onChange'> & { onPick: (instance?: string) => void };

const TodoPlace = ({ todo, onPick, onLeave }: TodoPlaceProps) => {
  const { self, others, todoSync } = useInstances(todo.project);
  const choices = todoInstanceChoices(others);

  return (
    <PlaceList
      title="Runs on"
      about={todo.title}
      note={todoSync ? undefined : TODO_SYNC_OFF}
      self={self}
      others={
        todoSync
          ? choices
          : choices.map((choice) => ({ ...choice, pickable: false, status: 'Todo sync is off' }))
      }
      used={todo.start?.instance}
      onPick={onPick}
      onLeave={onLeave}
    />
  );
};

type StartFieldProps = Omit<FieldProps, 'onChange'> & {
  field: 'workflow' | 'model' | 'thinking' | 'instance';
  onChange: (change: TodoStart) => void;
};

const StartField = ({ field, todo, onChange, onLeave }: StartFieldProps) => {
  const choices = useRunWorkflows(field === 'workflow')?.choices ?? [];
  const { title: about, start = {} } = todo;

  if (field === 'workflow') {
    return (
      <WorkflowPicker
        {...{ about, choices, onLeave }}
        used={start}
        auto={autoTodoWorkflow(todo)}
        onPick={onChange}
      />
    );
  }

  if (field === 'instance') {
    return (
      <TodoPlace todo={todo} onPick={(instance) => onChange({ instance })} onLeave={onLeave} />
    );
  }

  return (
    <ModelChoicePicker
      {...{ field, about, onLeave }}
      catalog={API_PATHS.availableModels}
      choice={start.model}
      unset={DEFAULT_TODO_MODEL}
      onChange={(model) => onChange({ model })}
    />
  );
};

type DeletePickerProps = Pick<FieldProps, 'onLeave'> & { onDelete: () => void };

const DeletePicker = ({ onDelete, onLeave }: DeletePickerProps) => (
  <Picker
    title={DELETE_TODO.title}
    note={DELETE_TODO.about}
    searchable={false}
    empty=""
    onLeave={onLeave}
    items={[
      { id: 'keep', label: 'Keep it', run: onLeave },
      { id: 'delete', label: DELETE_TODO.confirm, run: onDelete },
    ]}
  />
);

type TodoPickerProps = FieldProps & { field: TodoField; onDelete: () => void };

export const TodoPicker = ({ field, todo, onChange, onDelete, onLeave }: TodoPickerProps) => {
  const picked = (change: Partial<TodoDraft>) => {
    onChange(change);
    onLeave();
  };

  switch (field) {
    case 'delete':
      return <DeletePicker onDelete={onDelete} onLeave={onLeave} />;
    case 'links':
      return <LinksPicker todo={todo} onChange={onChange} onLeave={onLeave} />;
    case 'repeat':
      return (
        <RepeatPicker todo={todo} onChange={(repeat) => onChange({ repeat })} onLeave={onLeave} />
      );
    case 'project':
      return (
        <ProjectPicker
          about={todo.title}
          used={todo.project}
          first={{
            id: 'none',
            label: 'No project',
            current: !todo.project,
            run: () => picked({ project: undefined }),
          }}
          onPick={(project) => picked({ project })}
          onLeave={onLeave}
        />
      );
    default:
      return (
        <StartField
          field={field}
          todo={todo}
          onChange={(change) => picked({ start: { ...todo.start, ...change } })}
          onLeave={onLeave}
        />
      );
  }
};
