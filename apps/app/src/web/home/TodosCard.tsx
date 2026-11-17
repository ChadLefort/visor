import { Link } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Todo } from '@visor/shared/todo-list';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ListChecks } from 'lucide-react';
import { type FC, useState } from 'react';

import { QuickCapture } from '@/web/todos/QuickCapture';
import { dueLabel } from '@/web/todos/todo-dates';
import { groupTodos } from '@/web/todos/todo-groups';
import { CompletionStatus, TodoCompletion } from '@/web/todos/TodoCompletion';
import { VIEW_ICONS } from '@/web/views/view-icons';

import { roomIn, todosRoom, useHomeCardSize } from './home-card-size';
import { HomeCard, HomeEmpty } from './HomeCard';

type TodoRowProps = { todo: Todo; soon: boolean; onStatus: (message: string) => void };

const TodoRow: FC<TodoRowProps> = ({ todo, soon, onStatus }) => {
  const due = dueLabel(todo);

  return (
    <li className="home-todo">
      <TodoCompletion todo={todo} onStatus={onStatus} />
      <Link to="/todos" search={{ todo: todo.id }} className="home-row" {...{ [VIM.item]: true }}>
        <span className="home-row-text">{todo.title}</span>
        {due && (
          <time
            className="home-row-meta"
            dateTime={todo.dueAt}
            data-tone={soon ? 'warning' : undefined}
          >
            {due.label}
          </time>
        )}
      </Link>
    </li>
  );
};

/**
 * Open to-dos in To-dos' order, due first, with a box to check one off and a field to add one when
 * there's room. With none open it says so above the field, so the first one can be added here.
 */
export const TodosCard: FC<{ todos: Dashboard['todos'] }> = ({ todos }) => {
  const [status, setStatus] = useState('');
  const { capture, rows } = todosRoom(roomIn(useHomeCardSize()));
  const groups = groupTodos(todos ?? []);
  const due = new Set(groups.today);
  const open = [...groups.today, ...groups.upcoming.flatMap((day) => day.todos), ...groups.someday];

  return (
    <HomeCard
      title="To-dos"
      icon={VIEW_ICONS.todos}
      link={
        open.length > 0 && (
          <Link to="/todos" className="home-card-link" {...{ [VIM.stop]: true }}>
            All {open.length}
          </Link>
        )
      }
    >
      {open.length > 0 ? (
        <ul className="home-rows" {...{ [VIM.list]: 'controls' }}>
          {open.slice(0, rows).map((todo) => (
            <TodoRow key={todo.id} todo={todo} soon={due.has(todo)} onStatus={setStatus} />
          ))}
        </ul>
      ) : (
        <HomeEmpty
          icon={ListChecks}
          title="Nothing to do"
          detail="Add one below when something comes up."
        />
      )}
      <CompletionStatus message={status} />
      {capture && <QuickCapture inset />}
    </HomeCard>
  );
};
