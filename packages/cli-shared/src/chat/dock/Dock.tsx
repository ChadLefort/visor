import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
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

type DockProps = {
  snapshot: ConversationSnapshot;
  lists: readonly DockList[];
  actions: ConversationActions;
  run: Run;
  layout: ChatLayout;
};

export const Dock = ({ snapshot, lists, actions, run, layout }: DockProps) => {
  const { ticket, todos = [] } = snapshot;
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
    </box>
  );
};
