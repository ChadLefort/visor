import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ConversationTodo } from '@visor/shared/todos/todos';

import type { ConversationActions } from '../backend/actions';
import { useRun } from '../conversation/useRun';
import { useChat } from '../screen/store';
import type { ChatLayout } from '../window/layout';
import { dockPlace } from './dock-list';
import type { DockList } from './dock-list';
import { DockListView } from './DockListView';
import { DockButton, DockSection } from './DockSection';
import { checklistOpens, doneTodos, inTodoOrder, TODO_MARKS } from './todo-marks';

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

const TODOS_SHOWN = 6;

const Checklist = ({ todos, tall }: { todos: readonly ConversationTodo[]; tall: boolean }) => {
  const hex = useHex();
  const fold = useChat((state) => state.fold);
  const showTab = useChat((state) => state.showTab);
  const done = doneTodos(todos);
  const open = useChat((state) => state.folds.checklist) ?? checklistOpens(todos, tall);
  const ordered = inTodoOrder(todos);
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
      {more > 0 && (
        <text fg={hex.muted} paddingLeft={5} onMouseUp={press(() => showTab('details'))}>
          {`${more} more in Details`}
        </text>
      )}
    </DockSection>
  );
};

type DockProps = {
  snapshot: ConversationSnapshot;
  lists: readonly DockList[];
  actions: ConversationActions;
  layout: ChatLayout;
};

export const Dock = ({ snapshot, lists, actions, layout }: DockProps) => {
  const run = useRun();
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
