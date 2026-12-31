import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import { hasStages } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { TodoList } from '~/web/conversation/checklist/TodoList';
import { todosDone } from '~/web/conversation/checklist/todos-done';
import { Ring } from '~/web/runs/statusline/Ring';

import { StageList } from './StageList';
import { stagesDone } from './stages-done';
import '../assets/stage-control.css';

const stageWords = (ticket: Ticket) => {
  const { done, total } = stagesDone(ticket);
  const current = lifecycleSteps(ticket).find((step) => step.current);
  const name = ticket.status === 'completed' ? 'Completed' : current?.label;
  const state = current?.statusLabel;

  return {
    done,
    total,
    name,
    state,
    label: [`Stage ${name ?? 'not started'}`, state, `${done} of ${total} done`]
      .filter(Boolean)
      .join(', '),
  };
};

type ProgressWords = Omit<ReturnType<typeof stageWords>, 'name' | 'state'> &
  Partial<Pick<ReturnType<typeof stageWords>, 'name' | 'state'>>;

const checklistWords = (todos: readonly ConversationTodo[]): ProgressWords => {
  const done = todosDone(todos).length;

  return {
    done,
    total: todos.length,
    label: `Checklist, ${done} of ${todos.length} done`,
  };
};

const focusOnOpen = (body: HTMLElement | null) => body?.focus({ preventScroll: true });

type StageControlProps = {
  ticket: Ticket;
  todos: ConversationTodo[];
  agents: StageAgentProgress[];
};

export const StageControl: FC<StageControlProps> = ({ ticket, todos, agents }) => {
  const staged = hasStages(ticket);

  if (!staged && !todos.length) return null;

  const { done, total, name, state, label }: ProgressWords = staged
    ? stageWords(ticket)
    : checklistWords(todos);

  const title = staged ? 'Stages and checklist' : 'Checklist';

  return (
    <DialogTrigger>
      <TooltipTrigger>
        <Button
          className="stage-control"
          data-state={staged ? ticket.status : undefined}
          aria-label={label}
        >
          <Ring percent={total ? (done / total) * 100 : 0} size={16} />
          {name && <span className="stage-control-name">{name}</span>}
          <span className={state ? 'stage-control-state' : 'stage-control-count'}>
            {state ?? `${done}/${total}`}
          </span>
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
        <Tooltip placement="bottom">{title}</Tooltip>
      </TooltipTrigger>
      <ResponsivePopover
        title={title}
        className="run-actions-popover stage-popover"
        placement="bottom start"
        dialogClassName="picker-dialog"
      >
        <div
          ref={focusOnOpen}
          className="stage-popover-body"
          tabIndex={-1}
          {...{ [VIM.list]: 'controls' }}
        >
          {staged && <StageList ticket={ticket} />}
          <section className="stage-checklist" aria-label="Checklist">
            {staged && <h3>Checklist</h3>}
            {todos.length > 0 ? (
              <TodoList todos={todos} agents={agents} />
            ) : (
              <p>No checklist yet. Add one with /todo.</p>
            )}
          </section>
        </div>
      </ResponsivePopover>
    </DialogTrigger>
  );
};
