import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ConversationTodo } from '@visor/shared/todos/todos';

import { useChat } from '../screen/store';
import type { ChatLayout } from '../window/layout';
import { CHECKLIST, dockOpens, dockPlace, nextButton } from './dock-list';
import type { DockButton as Button, DockContents } from './dock-list';
import { DockListView } from './DockListView';
import { DockButton, DockSection } from './DockSection';
import { doneTodos, inTodoOrder, TODO_MARKS, todosLeft } from './todo-marks';

type ApprovalProps = { ticket: Ticket; button: Button; keyed: boolean };

const Approval = ({ ticket, button: { label, run }, keyed }: ApprovalProps) => {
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
      <DockButton label={label} keyed={keyed} onPress={run} />
    </box>
  );
};

const TODOS_SHOWN = 6;

const Checklist = ({ todos, tall }: { todos: readonly ConversationTodo[]; tall: boolean }) => {
  const hex = useHex();
  const fold = useChat((state) => state.fold);
  const showTab = useChat((state) => state.showTab);
  const done = doneTodos(todos);
  const chosen = useChat((state) => state.folds[CHECKLIST]);
  const open = dockOpens(todosLeft(todos), tall, chosen);
  const ordered = inTodoOrder(todos);
  const more = ordered.length - TODOS_SHOWN;

  return (
    <DockSection
      title="Checklist"
      detail={`${done} of ${todos.length} done`}
      open={open}
      onToggle={() => fold({ [CHECKLIST]: !open })}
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
  dock: DockContents;
  layout: ChatLayout;
};

export const Dock = ({ snapshot, dock, layout }: DockProps) => {
  const { ticket, todos = [] } = snapshot;
  const { approval, lists } = dock;

  const current = dockPlace(
    lists,
    useChat((state) => state.selected.dock),
  );

  const next = useChat((state) => nextButton(dock, state));

  return (
    <box flexDirection="column" flexShrink={0}>
      {approval && <Approval ticket={ticket} button={approval} keyed={next === approval} />}
      {todos.length > 0 && <Checklist todos={todos} tall={layout.tall} />}
      {lists.map((list) => (
        <DockListView
          key={list.id}
          list={list}
          current={current.row}
          holds={current.list === list}
          keyed={next !== undefined && !next.held && next === list.button}
          layout={layout}
        />
      ))}
    </box>
  );
};
