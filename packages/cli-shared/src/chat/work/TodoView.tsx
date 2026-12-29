import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { autoTodoWorkflow, DEFAULT_TODO_MODEL, projectName } from '@visor/shared/todos/start-words';
import { dueLabel, repeatLabel } from '@visor/shared/todos/todo-dates';
import { todoDraft } from '@visor/shared/todos/todo-draft';
import { isGoing } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import type { WorkflowChoice } from '@visor/shared/workflow/workflow-config';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useProjects } from '../backend/live';
import { useModelCatalog } from '../backend/useModelCatalog';
import { choiceName } from '../link-picker/choice-name';
import { useLinked } from '../runs/useInstances';
import { useRunWorkflows } from '../runs/useRunWorkflows';
import { useChat } from '../screen/store';
import { clip } from '../window/clip';
import { titledText } from '../window/titled-text';
import { TodoPicker } from './TodoPickers';
import type { TodoField } from './TodoPickers';
import { useOpenWork, useStartTodo } from './useStartTodo';
import { useTodoLinks } from './useTodoLinks';
import { useTodoWork } from './useTodoWork';
import { useTodoWrites } from './useTodoWrites';

const LINK_SHOWN = 40;

type TodoViewProps = { todo: Todo; onLeave: () => void };

type ShowField = (field: TodoField) => () => void;

type StartRow = { row: PickerItem; refusal?: string; question?: ReactNode };

const useStartRow = (todo: Todo): StartRow => {
  const openChat = useChat((state) => state.openChat);
  const work = useTodoWork([todo])(todo);
  const { nameOf } = useLinked(true);
  const openWork = useOpenWork();
  const { label, refusal, isStarting, start, question } = useStartTodo(todo, work);
  const base = { id: 'start', key: 's' };

  if (isGoing(work)) {
    const { key, on } = work;

    return {
      row: {
        ...base,
        label: on ? `Open its work on ${nameOf(on)}` : 'Open its work',
        run: () => (on ? void openWork(key, on) : openChat(key)),
      },
    };
  }

  if (work?.state === 'unknown') {
    return { row: { ...base, label: `Unknown on ${nameOf(work.on)}`, run: () => {} } };
  }

  return {
    row: {
      ...base,
      label: isStarting ? 'Starting...' : label,
      run: refusal || !work ? () => {} : start,
    },
    refusal: todo.completedAt ? undefined : refusal,
    question,
  };
};

const workflowLabel = (
  { start = {}, ticket, project }: Todo,
  choices: readonly WorkflowChoice[],
) => {
  if (start.chat) return 'Chat';

  return (
    choices.find(({ id }) => id === start.workflow)?.name ??
    start.workflow ??
    autoTodoWorkflow({ ticket, project }).name
  );
};

const useStartFields = (todo: Todo, show: ShowField): PickerItem[] => {
  const projects = useProjects();
  const choices = useRunWorkflows(true)?.choices ?? [];
  const catalog = useModelCatalog(API_PATHS.availableModels).data;
  const { self, others, nameOf } = useLinked(true);
  const { project, start: { model, instance } = {} } = todo;
  const known = catalog?.models.find(({ id }) => id === model?.modelId);

  return [
    {
      id: 'project',
      key: 'p',
      label: 'Project',
      detail: project ? projectName(project, projects) : 'None',
      run: show('project'),
    },
    {
      id: 'workflow',
      key: 'w',
      label: 'Workflow',
      detail: workflowLabel(todo, choices),
      run: show('workflow'),
    },
    {
      id: 'model',
      key: 'm',
      label: 'Model',
      detail: model ? (known?.name ?? model.modelId) : DEFAULT_TODO_MODEL,
      run: show('model'),
    },
    ...(model
      ? [
          {
            id: 'thinking',
            key: 't',
            label: 'Thinking',
            detail: model.thinkingLevel ?? 'Default',
            run: show('thinking'),
          },
        ]
      : []),
    ...(others.length || instance
      ? [
          {
            id: 'instance',
            key: 'i',
            label: 'Runs on',
            detail: instance ? nameOf(instance) : (self?.name ?? 'This computer'),
            run: show('instance'),
          },
        ]
      : []),
  ];
};

const useDetailFields = (todo: Todo, show: ShowField): PickerItem[] => {
  const edit = useChat((state) => state.edit);
  const { complete } = useTodoWrites();
  const { linked } = useTodoLinks(todo);
  const { id, title, notes, completedAt } = todo;
  const [first, ...more] = linked;
  const due = dueLabel(todo);
  const back = { pane: 'composer', overlay: 'work', target: id } as const;

  const links = [
    first && clip(choiceName(first), LINK_SHOWN),
    more.length ? `${more.length} more` : undefined,
  ]
    .filter(Boolean)
    .join(', ');

  return [
    {
      id: 'due',
      key: 'd',
      label: 'Due date',
      detail: due ? `${due.label}, ${due.time}` : 'None',
      run: () => edit({ what: 'due', id, back }, todoDraft(todo).due.replace('T', ' ')),
    },
    ...(due
      ? [
          {
            id: 'repeat',
            key: 'r',
            label: 'Repeat',
            detail: repeatLabel(todo.repeat) ?? 'Never',
            run: show('repeat'),
          },
        ]
      : []),
    { id: 'links', key: 'l', label: 'Links', detail: links || 'None', run: show('links') },
    {
      id: 'edit',
      key: 'e',
      label: 'Edit the title and notes',
      run: () => edit({ what: 'todo', id, back }, titledText(title, notes).trim()),
    },
    {
      id: 'complete',
      key: 'c',
      label: completedAt ? 'Reopen' : 'Mark done',
      run: () => complete(todo, !completedAt),
    },
    { id: 'delete', key: 'x', label: 'Delete...', run: show('delete') },
  ];
};

export const TodoView = ({ todo, onLeave }: TodoViewProps) => {
  const [field, setField] = useState<TodoField>();
  const [last, setLast] = useState('project');
  const { change, remove } = useTodoWrites();

  const show: ShowField = (next) => () => {
    setLast(next);
    setField(next);
  };

  const starts = useStartFields(todo, show);
  const details = useDetailFields(todo, show);
  const { row, refusal, question } = useStartRow(todo);

  if (question) return question;

  if (field) {
    return (
      <TodoPicker
        field={field}
        todo={todo}
        onChange={(changed) => change(todo, changed)}
        onDelete={() => {
          remove(todo);
          onLeave();
        }}
        onLeave={() => setField(undefined)}
      />
    );
  }

  return (
    <Picker
      title="Todo"
      about={todo.completedAt ? 'Done' : dueLabel(todo)?.label}
      wide
      searchable={false}
      note={[todo.title, todo.notes.trim(), refusal].filter(Boolean).join('\n\n')}
      initial={last}
      empty=""
      onLeave={onLeave}
      items={[...starts, ...(todo.completedAt ? [] : [row]), ...details]}
    />
  );
};
