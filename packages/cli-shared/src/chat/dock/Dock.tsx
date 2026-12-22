import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { PendingMessage } from '@visor/shared/chats/transcript';
import type { ConversationTodo } from '@visor/shared/todos/todos';

import { AgentList } from '../agents/AgentList';
import type { ConversationActions } from '../backend/actions';
import { useChat } from '../screen/store';
import { DockSection } from './DockSection';

type Run = (action: () => Promise<unknown>) => void;

type ApprovalProps = { ticket: Ticket; onApprove: () => void };

const Approval = ({ ticket, onApprove }: ApprovalProps) => {
  const hex = useHex();
  const stage = stageNameOf(ticket, ticket.stage);

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      gap={2}
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      paddingX={1}
    >
      <Line fg={hex.warn}>{`${icons.pause}  ${stage} is ready to start`}</Line>
      <text flexShrink={0} onMouseUp={press(onApprove)}>
        <span fg={hex.blue} attributes={TextAttributes.BOLD}>
          {'ctrl+y  '}
        </span>
        <span fg={hex.panel} bg={hex.primary} attributes={TextAttributes.BOLD}>
          {`  Start ${stage}  `}
        </span>
      </text>
    </box>
  );
};

const TODO_MARKS = {
  completed: { mark: icons.checkmark, color: 'success', text: 'secondary' },
  in_progress: { mark: icons.circleFilled, color: 'info', text: 'text' },
  pending: { mark: icons.circle, color: 'muted', text: 'text' },
} as const;

const TODOS_SHOWN = 6;

const TODO_ORDER = ['in_progress', 'pending', 'completed'] as const;

const Checklist = ({ todos, tall }: { todos: readonly ConversationTodo[]; tall: boolean }) => {
  const hex = useHex();
  const fold = useChat((state) => state.fold);
  const done = todos.filter(({ status }) => status === 'completed').length;
  const open = useChat((state) => state.folds.checklist) ?? (tall && done < todos.length);
  const ordered = TODO_ORDER.flatMap((status) => todos.filter((todo) => todo.status === status));
  const more = ordered.length - TODOS_SHOWN;

  return (
    <DockSection
      title="Checklist"
      detail={`${done} of ${todos.length} done`}
      open={open}
      onToggle={() => fold({ checklist: !open })}
    >
      {ordered.slice(0, TODOS_SHOWN).map(({ id, subject, status }) => {
        const { mark, color, text } = TODO_MARKS[status];

        return (
          <Line key={id} fg={hex[text]} paddingLeft={2}>
            <span fg={hex[color]}>{`${mark}  `}</span>
            {subject}
          </Line>
        );
      })}
      {more > 0 && <text fg={hex.muted} paddingLeft={5}>{`${more} more`}</text>}
    </DockSection>
  );
};

type AgentsProps = { agents: readonly StageAgentProgress[]; tall: boolean; width: number };

const Agents = ({ agents, tall, width }: AgentsProps) => {
  const fold = useChat((state) => state.fold);
  const focused = useChat((state) => state.pane === 'agents');
  const chosen = useChat((state) => state.folds.agents);
  const working = agents.filter(({ status }) => status === 'running').length;
  const open = focused || (chosen ?? (tall && working > 0));

  return (
    <DockSection
      title="Agents"
      detail={working ? `${working} working` : `${agents.length} done`}
      open={open}
      onToggle={() => fold({ agents: !open })}
    >
      <AgentList agents={agents} width={width} />
    </DockSection>
  );
};

type PendingProps = {
  messages: readonly PendingMessage[];
  onSendNow: (id: string) => void;
  onTakeBack: (id: string) => void;
};

const Pending = ({ messages, onSendNow, onTakeBack }: PendingProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      paddingX={1}
    >
      {messages.map(({ id, text, images, mode }) => (
        <box key={id} flexDirection="row" justifyContent="space-between" gap={2}>
          <Line fg={hex.text}>
            <span fg={hex.muted}>{`${icons.clock}  `}</span>
            {text.trim() || (images === 1 ? '1 image' : `${images} images`)}
            <span fg={hex.muted}>
              {mode === 'steer' ? '  Goes in after the current step' : '  Goes in after this turn'}
            </span>
          </Line>
          <box flexDirection="row" gap={2} flexShrink={0}>
            <text fg={hex.blue} onMouseUp={press(() => onSendNow(id))}>
              Send now
            </text>
            <text fg={hex.muted} onMouseUp={press(() => onTakeBack(id))}>
              Take back
            </text>
          </box>
        </box>
      ))}
    </box>
  );
};

type DockProps = {
  snapshot: ConversationSnapshot;
  agents: readonly StageAgentProgress[];
  actions: ConversationActions;
  run: Run;
  tall: boolean;
  width: number;
  onTakeBack: (id: string) => void;
};

export const Dock = ({ snapshot, agents, actions, run, tall, width, onTakeBack }: DockProps) => {
  const { ticket, todos = [], pending } = snapshot;

  return (
    <box flexDirection="column" flexShrink={0}>
      {ticket.status === 'approval' && (
        <Approval ticket={ticket} onApprove={() => run(() => actions.approve(ticket.stage))} />
      )}
      {todos.length > 0 && <Checklist todos={todos} tall={tall} />}
      {agents.length > 0 && <Agents agents={agents} tall={tall} width={width} />}
      {pending.length > 0 && (
        <Pending
          messages={pending}
          onSendNow={(id) => run(() => actions.sendNow(id))}
          onTakeBack={onTakeBack}
        />
      )}
    </box>
  );
};
