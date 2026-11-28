import type { CouncilRun } from '@visor/shared/council';
import type { Run } from '@visor/shared/orchestration';
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import type { ConversationTodo } from '@visor/shared/todos';
import type { Ticket, TicketStage } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Circle, CircleCheck, CircleDot } from 'lucide-react';
import type * as React from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { CouncilPanel } from '~/web/council/CouncilPanel';
import { RunsPanel } from '~/web/orchestration/RunsPanel';
import { StageAgents } from '~/web/runs/agents/StageAgents';

import { ProgressSection } from './ProgressSection';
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

// Only a todo with more to say opens; the rest are plain rows.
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

  // While work remains, finished todos fold away; once everything is done they're the list.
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
  /** The ticket's stages, which name the stage each subagent worked in. */
  stages?: readonly TicketStage[];
  todos: ConversationTodo[];
  agents: StageAgentProgress[];
  review?: { folder: string; files: ReviewFile[] };
  /** The runs an orchestrator started, which come first. */
  runs?: { orchestrator: Pick<Ticket, 'key' | 'repository'>; runs: Run[]; onAddRun: () => void };
  /** The newest council it ran, whose members show there rather than among the agents. */
  council?: CouncilRun;
};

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

  if (!todos.length && !helpers.length && !reviewing && !runs?.runs.length && !council) return null;

  return (
    <div className="conversation-progress" aria-label="Conversation progress">
      {runs && <RunsPanel {...runs} />}
      {council && (
        <CouncilPanel ticketKey={ticketKey} stages={stages} run={council} agents={agents} />
      )}
      {todos.length > 0 && <TodoProgress todos={todos} />}
      <StageAgents ticketKey={ticketKey} stages={stages} agents={helpers} />
      {reviewing && <ReviewProgress folder={review.folder} files={review.files} />}
    </div>
  );
};
