import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { PendingMessage } from '@visor/shared/chats/transcript';
import type { ConversationTodo } from '@visor/shared/todos/todos';

import type { ConversationActions } from '../backend/actions';
import { useChat } from '../screen/store';
import type { ChatLayout } from '../window/layout';
import { dockPlace } from './dock-list';
import type { DockList } from './dock-list';
import { DockListView } from './DockListView';
import { DockButton, DockSection } from './DockSection';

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
      <DockButton label={`Start ${stage}`} keyed onPress={onApprove} />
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
  lists: readonly DockList[];
  actions: ConversationActions;
  run: Run;
  layout: ChatLayout;
  onTakeBack: (id: string) => void;
};

export const Dock = ({ snapshot, lists, actions, run, layout, onTakeBack }: DockProps) => {
  const { ticket, todos = [], pending } = snapshot;
  const chosen = useChat((state) => state.selected.dock);
  const current = dockPlace(lists, chosen);
  const approval = ticket.status === 'approval';
  const first = approval ? undefined : lists.find(({ button }) => button);

  return (
    <box flexDirection="column" flexShrink={0}>
      {approval && (
        <Approval ticket={ticket} onApprove={() => run(() => actions.approve(ticket.stage))} />
      )}
      {todos.length > 0 && <Checklist todos={todos} tall={layout.tall} />}
      {lists.map((list) => (
        <DockListView
          key={list.id}
          list={list}
          current={current.row}
          holds={current.list === list}
          keyed={list === first}
          layout={layout}
        />
      ))}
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
