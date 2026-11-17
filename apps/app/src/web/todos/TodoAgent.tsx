import { useNavigate } from '@tanstack/react-router';
import { type Todo, todoSeries } from '@visor/shared/todo-list';
import type { FC } from 'react';
import { MenuItem } from 'react-aria-components';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { AgentRow } from '@/web/planning/AgentRow';

import { useRemoteBoard } from './remote-board';
import { todoDateTime } from './todo-dates';

/**
 * A to-do's schedules, and a Board task Start as workflow made before, which still opens on the
 * Board. Start, beside the text, is how a to-do starts work now.
 */
export const TodoAgent: FC<{ todo: Todo }> = ({ todo }) => {
  const navigate = useNavigate();
  const board = useRemoteBoard(todo);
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
      menu={
        todo.workflow && (
          <MenuItem key="board" id="board">
            {board ? `Open on ${board.name}'s Board` : 'Open on the Board'}
          </MenuItem>
        )
      }
      onMenu={(key) => {
        if (key === 'board') void (board ? board.open() : navigate({ to: '/board' }));
      }}
    >
      <InstanceUnanswered name={board?.unanswered ? board.name : undefined} />
    </AgentRow>
  );
};
