import { todoSeries } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import type { FC } from 'react';

import { AgentRow } from '~/web/planning/AgentRow';
import { browserTimeZone } from '~/web/shared/time-zone';

import { todoDateTime } from './todo-dates';

export const TodoAgent: FC<{ todo: Todo }> = ({ todo }) => {
  const timeZone = todo.timeZone ?? browserTimeZone();

  return (
    <AgentRow
      sourceId={todo.id}
      scheduleId={todoSeries(todo)}
      isDisabled={Boolean(todo.completedAt)}
      startsChat={false}
      schedule={{
        context: { todoIds: [todoSeries(todo)], conversationKeys: todo.conversationKeys },
        name: todo.title.slice(0, 100),
        timeZone,
        at: todo.dueAt ? todoDateTime(todo.dueAt, timeZone) : undefined,
      }}
    />
  );
};
