import type { CouncilRun } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import type { Ticket, TicketStage } from '@visor/shared/types';
import type { Run } from '@visor/shared/workflow/orchestration';
import { Button } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Circle, CircleCheck, CircleDot } from 'lucide-react';
import type * as React from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { CouncilPanel } from '~/web/council/CouncilPanel';
import { RunsPanel } from '~/web/orchestration/RunsPanel';
import { StageAgents } from '~/web/runs/agents/StageAgents';

import { markVerticalScrollEdges } from './composer/scroll-edges';
import { ProgressSection, ReopenProgressSection } from './ProgressSection';
import type { ReviewFile } from './review-threads/open-threads';
import { ReviewProgress } from './review-threads/ReviewProgress';
import './assets/progress.css';

const STATUS_ICONS = {
  completed: CircleCheck,
  in_progress: CircleDot,
  pending: Circle,
} as const;

const TodoLabel: React.FC<{ todo: ConversationTodo }> = ({ todo }) => {
  const Icon = STATUS_ICONS[todo.status];

  return (
    <>
      <Icon size={14} className="progress-status" />
      {todo.id.startsWith('owner-') && <span className="progress-owner">You</span>}
      <span className="progress-truncate">{todo.subject}</span>
    </>
  );
};

const TodoRow: React.FC<{ todo: ConversationTodo }> = ({ todo }) => (
  <li
    className={todo.status === 'in_progress' ? 'progress-todo progress-active' : 'progress-todo'}
    data-status={todo.status}
  >
    {todo.detail ? (
      <Disclosure className="progress-disclosure">
        <Heading level={4}>
          <Button
            slot="trigger"
            className="progress-row"
            aria-label={`${todo.subject}: ${todo.status.replaceAll('_', ' ')}`}
            {...{ [VIM.item]: true }}
          >
            <TodoLabel todo={todo} />
            <ChevronRight size={13} className="progress-chevron" />
          </Button>
        </Heading>
        <DisclosurePanel className="progress-detail">
          <p>{todo.detail}</p>
        </DisclosurePanel>
      </Disclosure>
    ) : (
      // Focusable only for j and k, so they read through every todo; Tab passes it by.
      <div
        role="group"
        className="progress-row"
        aria-label={`${todo.subject}: ${todo.status.replaceAll('_', ' ')}`}
        tabIndex={-1}
        {...{ [VIM.item]: true }}
      >
        <TodoLabel todo={todo} />
      </div>
    )}
  </li>
);

type TodoProgressProps = { todos: ConversationTodo[] };

const TodoProgress: React.FC<TodoProgressProps> = ({ todos }) => {
  const done = todos.filter((todo) => todo.status === 'completed');

  const open = [
    ...todos.filter((todo) => todo.status === 'in_progress'),
    ...todos.filter((todo) => todo.status === 'pending'),
  ];

  const visible = open.length ? open : done;
  const folded = open.length ? done : [];

  return (
    <ProgressSection
      id="todos"
      label="Checklist"
      title={
        <>
          Checklist{' '}
          <span>
            · {done.length} of {todos.length}
            <span className="progress-wordy"> done</span>
          </span>
        </>
      }
    >
      <ul className="progress-tree">
        {visible.map((todo) => (
          <TodoRow key={todo.id} todo={todo} />
        ))}
      </ul>
      {folded.length > 0 && (
        <Disclosure className="progress-overflow">
          <Heading level={4}>
            <Button slot="trigger" className="progress-more" {...{ [VIM.stop]: true }}>
              <ChevronRight size={13} />
              {folded.length} done
            </Button>
          </Heading>
          <DisclosurePanel>
            <ul className="progress-tree">
              {folded.map((todo) => (
                <TodoRow key={todo.id} todo={todo} />
              ))}
            </ul>
          </DisclosurePanel>
        </Disclosure>
      )}
    </ProgressSection>
  );
};

type ConversationProgressProps = {
  ticketKey: string;
  stages?: readonly TicketStage[];
  todos: ConversationTodo[];
  agents: StageAgentProgress[];
  review?: { folder: string; files: ReviewFile[] };
  runs?: {
    orchestrator: Pick<Ticket, 'key' | 'repository'>;
    runs: Run[];
    combinable?: string[];
    onAddRun: () => void;
  };
  council?: CouncilRun;
};

const runningAgentIds = (agents: readonly StageAgentProgress[]) =>
  agents
    .filter((agent) => agent.status === 'running')
    .map((agent) => agent.id)
    .toSorted()
    .join(',');

export const ConversationProgress: React.FC<ConversationProgressProps> = ({
  ticketKey,
  stages,
  todos,
  agents,
  review,
  runs,
  council,
}) => {
  const reviewing = review && review.files.length > 0;
  const helpers = agents.filter((agent) => !agent.council);
  const runningAgents = runningAgentIds(helpers);

  const visible = Boolean(
    todos.length || helpers.length || reviewing || runs?.runs.length || council,
  );

  return (
    <>
      <ReopenProgressSection id="agents" activeKey={runningAgents} />
      {visible && (
        <div
          ref={markVerticalScrollEdges}
          className="conversation-progress"
          aria-label="Conversation progress"
        >
          {runs && <RunsPanel {...runs} />}
          {council && (
            <CouncilPanel ticketKey={ticketKey} stages={stages} run={council} agents={agents} />
          )}
          {todos.length > 0 && <TodoProgress todos={todos} />}
          <StageAgents ticketKey={ticketKey} stages={stages} agents={helpers} />
          {reviewing && <ReviewProgress directory={review.folder} files={review.files} />}
        </div>
      )}
    </>
  );
};
