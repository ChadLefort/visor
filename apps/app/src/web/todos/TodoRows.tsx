import type { Ticket } from '@visor/shared/chats/ticket';
import type { Cron } from '@visor/shared/crons/crons';
import { dueLabel } from '@visor/shared/todos/todo-dates';
import { moveTarget } from '@visor/shared/todos/todo-groups';
import type { Todo } from '@visor/shared/todos/todo-list';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { GripVertical } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  DropIndicator,
  GridList,
  GridListItem,
  useDragAndDrop,
} from 'react-aria-components';

import { MoreMenu } from '~/web/shared/MoreMenu';

import { DeleteTodoDialog } from './DeleteTodo';
import { useTodoMenu } from './todo-menu';
import type { TodoState } from './todo-state';
import { useTodoTip } from './todo-tip';
import { TodoCompletion } from './TodoCompletion';
import { DueChip, TodoRowChips } from './TodoRowChips';
import { RowStart } from './TodoStart';
import { TodoTip } from './TodoTip';

export type TodoRowsContext = {
  order: string[];
  conversations: Ticket[];
  states: ReadonlyMap<string, TodoState>;
  crons: Cron[];
  moving: boolean;
  onMove: (id: string, beforeId: string | null) => void;
  onOpen: (id: string) => void;
  onSelect: (key: string) => void;
  onStatus: (message: string) => void;
  open?: string;
};

type TodoRowsProps = TodoRowsContext & {
  label: string;
  todos: Todo[];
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

const RowTitle: FC<{ title: string; focused: boolean }> = ({ title, focused }) => {
  const { attach, node, props, shown } = useTodoTip(true, focused);

  return (
    <>
      <span ref={attach} className="todo-row-title" {...props}>
        {title}
      </span>
      <TodoTip anchor={node} open={shown}>
        {title}
      </TodoTip>
    </>
  );
};

type TodoRowCellsProps = {
  todo: Todo;
  context: TodoRowsContext;
  sections: ContextMenuItem[][];
  focused: boolean;
  sortable: boolean;
};

const TodoRowCells: FC<TodoRowCellsProps> = ({ todo, context, sections, focused, sortable }) => (
  <>
    <TodoCompletion todo={todo} onStatus={context.onStatus} />
    <div className="todo-row-main">
      <RowTitle title={todo.title} focused={focused} />
      <TodoRowChips
        todo={todo}
        conversations={context.conversations}
        state={context.states.get(todo.id)}
        crons={context.crons}
        onSelect={context.onSelect}
      />
    </div>
    <div className="todo-row-end">
      <DueChip todo={todo} />
      <div className="todo-row-actions">
        <div className="todo-row-start">
          <RowStart
            todo={todo}
            state={context.states.get(todo.id)}
            conversations={context.conversations}
            onSelect={context.onSelect}
          />
        </div>
        <MoreMenu
          label={`More actions for ${todo.title}`}
          title={`${todo.title} actions`}
          sections={sections}
          className="icon-button todo-more"
        />
      </div>
    </div>
    {sortable && (
      <Button slot="drag" className="todo-drag" aria-label={`Drag ${todo.title}`}>
        <GripVertical size={16} aria-hidden="true" />
      </Button>
    )}
  </>
);

export const TodoRows: FC<TodoRowsProps> = ({ label, todos, sortable = false, ...context }) => {
  const dragAndDropHooks = useRowDrag(context, sortable);
  const [deleting, setDeleting] = useState<Todo>();
  const openMenu = useContextMenu();

  const menuFor = useTodoMenu({
    onOpen: context.onOpen,
    onDelete: setDeleting,
    onStatus: context.onStatus,
  });

  return (
    <>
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
            data-context-menu
            onContextMenu={(event) => openMenu?.(event, menuFor(todo))}
          >
            {({ isFocusVisible }) => (
              <TodoRowCells
                todo={todo}
                context={context}
                sections={menuFor(todo)}
                focused={isFocusVisible}
                sortable={sortable}
              />
            )}
          </GridListItem>
        )}
      </GridList>
      {deleting && (
        <DeleteTodoDialog
          todo={deleting}
          isOpen
          onOpenChange={(open) => {
            if (!open) setDeleting(undefined);
          }}
          onDeleted={() => setDeleting(undefined)}
        />
      )}
    </>
  );
};
