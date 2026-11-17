import { useNavigate } from '@tanstack/react-router';
import { type Todo, todoSeries } from '@visor/shared/todo-list';
import type { FC } from 'react';
import { MenuItem } from 'react-aria-components';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { AgentRow } from '@/web/planning/AgentRow';
import { browserTimeZone } from '@/web/shared/time-zone';

import { useStartTodoWorkflow } from './hooks';
import { useRemoteBoard } from './remote-board';
import { todoDateTime } from './todo-dates';

type TodoAgentProps = { todo: Todo; onStarted: (todo: Todo) => void };

// The Board workflow is the heavier path, so it waits in the menu.
export const TodoAgent: FC<TodoAgentProps> = ({ todo, onStarted }) => {
  const navigate = useNavigate();
  const workflow = useStartTodoWorkflow(todo.id);
  const board = useRemoteBoard(todo);
  const timeZone = todo.timeZone ?? browserTimeZone();

  return (
    <AgentRow
      sourceId={todo.id}
      scheduleId={todoSeries(todo)}
      isDisabled={Boolean(todo.completedAt)}
      schedule={{
        context: { todoIds: [todoSeries(todo)], conversationKeys: todo.conversationKeys },
        name: todo.title.slice(0, 100),
        timeZone,
        at: todo.dueAt ? todoDateTime(todo.dueAt, timeZone) : undefined,
      }}
      menu={
        todo.workflow ? (
          // Each item keeps its own key, so React never reuses one as the other, whose id can't change.
          <MenuItem key="board" id="board">
            {board ? `Open on ${board.name}'s Board` : 'Open on the Board'}
          </MenuItem>
        ) : (
          <MenuItem
            key="workflow"
            id="workflow"
            isDisabled={workflow.isPending || Boolean(todo.completedAt)}
          >
            Start as workflow
          </MenuItem>
        )
      }
      onMenu={(key) => {
        if (key === 'board') void (board ? board.open() : navigate({ to: '/board' }));

        if (key === 'workflow') {
          workflow.submit({ revision: todo.revision }, (result) => onStarted(result.todo));
        }
      }}
    >
      <InstanceUnanswered name={board?.unanswered ? board.name : undefined} />
    </AgentRow>
  );
};
