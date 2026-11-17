import { type Todo, todoSeries } from '@visor/shared/todo-list';
import type { FC } from 'react';

import { AgentRow } from '@/web/planning/AgentRow';

import { todoDateTime } from './todo-dates';

/** A todo's schedules. Start, beside the text, is how a todo starts work. */
export const TodoAgent: FC<{ todo: Todo }> = ({ todo }) => {
  const timeZone = todo.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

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
