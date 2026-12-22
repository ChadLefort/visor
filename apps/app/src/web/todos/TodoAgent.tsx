import { localTimeZone } from '@visor/shared/time/time-zone';
import { todoDateTime } from '@visor/shared/todos/todo-dates';
import { todoSeries } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import type { FC } from 'react';

import { AgentRow } from '~/web/planning/AgentRow';

export const TodoAgent: FC<{ todo: Todo }> = ({ todo }) => {
  const timeZone = todo.timeZone ?? localTimeZone();

  return (
    <AgentRow
      sourceId={todo.id}
      scheduleId={todoSeries(todo)}
      isDisabled={Boolean(todo.completedAt)}
      startsChat={false}
      schedule={{
        context: { todoIds: [todoSeries(todo)], conversationKeys: todo.conversationKeys },
        name: todo.title,
        timeZone,
        at: todo.dueAt ? todoDateTime(todo.dueAt, timeZone) : undefined,
      }}
    />
  );
};
