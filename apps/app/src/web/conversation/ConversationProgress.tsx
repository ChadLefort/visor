import type { CouncilRun } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { Ticket, TicketStage } from '@visor/shared/chats/ticket';
import type { ReviewFile } from '@visor/shared/comment-threads/open-threads';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import type { Run } from '@visor/shared/workflow/orchestration';
import type * as React from 'react';

import { CouncilPanel } from '~/web/council/CouncilPanel';
import { RunsPanel } from '~/web/orchestration/RunsPanel';
import { StageAgents } from '~/web/runs/agents/StageAgents';

import { TodoList } from './checklist/TodoList';
import { todosDone } from './checklist/todos-done';
import { markVerticalScrollEdges } from './composer/scroll-edges';
import { ProgressSection, ReopenProgressSection } from './ProgressSection';
import { ReviewProgress } from './review-threads/ReviewProgress';
import './assets/progress.css';

const TodoProgress: React.FC<React.ComponentProps<typeof TodoList>> = (list) => (
  <ProgressSection
    id="todos"
    label="Checklist"
    title={
      <>
        Checklist{' '}
        <span>
          · {todosDone(list.todos).length} of {list.todos.length}
          <span className="progress-wordy"> done</span>
        </span>
      </>
    }
  >
    <TodoList {...list} />
  </ProgressSection>
);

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
          data-run-shape="progress"
        >
          {runs && <RunsPanel {...runs} />}
          {council && (
            <CouncilPanel ticketKey={ticketKey} stages={stages} run={council} agents={agents} />
          )}
          {todos.length > 0 && <TodoProgress todos={todos} agents={helpers} />}
          <StageAgents ticketKey={ticketKey} stages={stages} agents={helpers} />
          {reviewing && <ReviewProgress directory={review.folder} files={review.files} />}
        </div>
      )}
    </>
  );
};
