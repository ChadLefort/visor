import type { Cron } from '@visor/shared/crons';
import { moveTarget } from '@visor/shared/todo-groups';
import type { Todo } from '@visor/shared/todo-list';
import type { Ticket } from '@visor/shared/types';
import { GripVertical } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  DropIndicator,
  GridList,
  GridListItem,
  useDragAndDrop,
} from 'react-aria-components';

import { dueLabel } from './todo-dates';
import type { TodoState } from './todo-state';
import { useTodoTip } from './todo-tip';
import { TodoCompletion } from './TodoCompletion';
import { DueChip, TodoRowChips } from './TodoRowChips';
import { RowStart } from './TodoStart';
import { TodoTip } from './TodoTip';

export type TodoRowsContext = {
  /** Every todo in the owner's order, which a move places this group's rows within. */
  order: string[];
  conversations: Ticket[];
  /** Each todo's state, read once for the page. */
  states: ReadonlyMap<string, TodoState>;
  crons: Cron[];
  moving: boolean;
  onMove: (id: string, beforeId: string | null) => void;
  onOpen: (id: string) => void;
  onSelect: (key: string) => void;
  /** Says what a row's checkbox did, on the page, since the row may move away. */
  onStatus: (message: string) => void;
  /** The todo whose details are open, whose row shows it. */
  open?: string;
};

type TodoRowsProps = TodoRowsContext & {
  label: string;
  todos: Todo[];
  /** Rows the owner can drag into another order; completed ones stay latest first. */
  sortable?: boolean;
};

const useRowDrag = ({ order, moving, onMove }: TodoRowsContext, sortable: boolean) =>
  useDragAndDrop<Todo>({
    isDisabled: !sortable || moving,
    getItems: (_keys, items) => items.map((todo) => ({ 'text/plain': todo.title })),
    getAllowedDropOperations: () => ['move'],
    onReorder: ({ keys, target }) => {
      const [id] = [...keys];

      if (keys.size !== 1 || id === undefined || target.dropPosition === 'on') return;

      const beforeId = moveTarget(order, String(id), String(target.key), target.dropPosition);

      if (beforeId !== undefined) onMove(String(id), beforeId);
    },
    renderDropIndicator: (target) => (
      <DropIndicator className="todo-drop-indicator" target={target} />
    ),
  }).dragAndDropHooks;

// One line; the whole title is the row's name and the dialog's, and a tooltip while it's cut short,
// on hover or with the row focused from the keyboard.
const RowTitle: FC<{ title: string; focused: boolean }> = ({ title, focused }) => {
  const { attach, node, props, shown, cut } = useTodoTip(true);

  return (
    <>
      <span ref={attach} className="todo-row-title" {...props}>
        {title}
      </span>
      <TodoTip anchor={node} open={shown || (focused && cut)}>
        {title}
      </TodoTip>
    </>
  );
};

/** One group's rows: open a todo with Enter or a click, and drag it within the group. */
export const TodoRows: FC<TodoRowsProps> = ({ label, todos, sortable = false, ...context }) => {
  const dragAndDropHooks = useRowDrag(context, sortable);

  return (
    <GridList
      aria-label={label}
      className="todo-rows"
      items={todos}
      selectionMode="none"
      dragAndDropHooks={dragAndDropHooks}
      onAction={(key) => context.onOpen(String(key))}
      // A chat or cron can change while its todo doesn't, and the list would keep the old row.
      dependencies={[
        context.conversations,
        context.states,
        context.crons,
        context.onSelect,
        context.open,
        sortable,
      ]}
    >
      {(todo) => (
        <GridListItem
          id={todo.id}
          textValue={todo.title}
          className="todo-row"
          data-todo={todo.id}
          data-done={todo.completedAt ? true : undefined}
          data-open={todo.id === context.open || undefined}
          data-overdue={dueLabel(todo)?.overdue || undefined}
        >
          {({ isFocusVisible }) => (
            <>
              <TodoCompletion todo={todo} onStatus={context.onStatus} />
              <div className="todo-row-main">
                <RowTitle title={todo.title} focused={isFocusVisible} />
                <TodoRowChips
                  todo={todo}
                  conversations={context.conversations}
                  state={context.states.get(todo.id)}
                  crons={context.crons}
                  onSelect={context.onSelect}
                />
              </div>
              {/* When it's due and Start share the row's end, so dates line up down the list. */}
              <div className="todo-row-end">
                <DueChip todo={todo} />
                <div className="todo-row-start">
                  <RowStart
                    todo={todo}
                    state={context.states.get(todo.id)}
                    conversations={context.conversations}
                    onSelect={context.onSelect}
                  />
                </div>
              </div>
              {sortable && (
                <Button slot="drag" className="todo-drag" aria-label={`Drag ${todo.title}`}>
                  <GripVertical size={16} aria-hidden="true" />
                </Button>
              )}
            </>
          )}
        </GridListItem>
      )}
    </GridList>
  );
};
