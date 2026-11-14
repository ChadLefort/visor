import type { Dashboard } from '@visor/shared/dashboard';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import {
  BOARD_COLUMNS,
  type BoardCard,
  type BoardColumn,
  type MoveBoardCardInput,
  MoveBoardCardInputSchema,
} from '@visor/shared/tasks/task-board';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react';
import { type FC, type Key, useRef } from 'react';
import { DropIndicator, isTextDropItem, useDragAndDrop } from 'react-aria-components';

import { BoardCardList, BoardColumn as Column, BoardMoveControls } from '@/web/board/BoardColumn';

import { TaskCard } from './TaskCard';

const CARD_TYPE = 'application/x-visor-board-card';

type BoardLaneProps = {
  column: BoardColumn;
  cards: BoardCard[];
  dashboard: Dashboard;
  pending: boolean;
  onMove: (input: MoveBoardCardInput) => void;
  onEdit: (task: LocalTask) => void;
  onSelect: (id: string) => void;
  onDeleted?: (id: string) => void;
};

type LaneMoves = Pick<BoardLaneProps, 'cards' | 'column' | 'onMove'> & { revision: number };

const move = (
  lane: LaneMoves,
  id: string,
  version: number,
  key?: string | number,
  position?: 'before' | 'after' | 'on',
) => {
  if (id === key) return;

  const remaining = lane.cards.filter((card) => card.id !== id);
  const index = remaining.findIndex((card) => card.id === key);

  if (key !== undefined && index < 0) return;

  const beforeId =
    key === undefined ? null : (remaining[index + (position === 'after' ? 1 : 0)]?.id ?? null);

  lane.onMove({ id, revision: version, column: lane.column, beforeId });
};

// Up and down are relative to this lane; a lane name moves the card to the top of that lane.
const moveTo = ({ cards, column, revision, onMove }: LaneMoves, card: BoardCard, key: Key) => {
  const index = cards.findIndex((item) => item.id === card.id);

  if (key === 'up')
    onMove({ id: card.id, revision, column, beforeId: cards[index - 1]?.id ?? null });
  else if (key === 'down')
    onMove({ id: card.id, revision, column, beforeId: cards[index + 2]?.id ?? null });
  else {
    const destination = BOARD_COLUMNS.find((lane) => lane === key);

    if (destination) onMove({ id: card.id, revision, column: destination, beforeId: null });
  }
};

const moveMenu = (lane: LaneMoves, pending: boolean, card: BoardCard): ContextMenuItem => ({
  id: 'move',
  label: 'Move',
  icon: ArrowRight,
  isDisabled: pending,
  items: [
    {
      id: 'up',
      label: 'Move up',
      icon: ArrowUp,
      isDisabled: lane.cards[0]?.id === card.id,
      onAction: () => moveTo(lane, card, 'up'),
    },
    {
      id: 'down',
      label: 'Move down',
      icon: ArrowDown,
      isDisabled: lane.cards.at(-1)?.id === card.id,
      onAction: () => moveTo(lane, card, 'down'),
    },
    ...BOARD_COLUMNS.filter((column) => column !== lane.column).map((column) => ({
      id: column,
      label: `Move to ${column}`,
      onAction: () => moveTo(lane, card, column),
    })),
  ],
});

const readDrop = async (
  lane: LaneMoves,
  items: Parameters<typeof isTextDropItem>[0][],
  key?: string | number,
  position?: 'before' | 'after' | 'on',
) => {
  if (items.length !== 1) return;

  const item = items[0];

  if (!item || !isTextDropItem(item) || !item.types.has(CARD_TYPE)) return;

  try {
    const text = await item.getText(CARD_TYPE);

    if (text.length > 500) return;

    const card = MoveBoardCardInputSchema.safeParse(JSON.parse(text));

    if (!card.success) return;

    move(lane, card.data.id, card.data.revision, key, position);
  } catch {
    // External drag data is untrusted and cannot create board cards.
  }
};

const useLaneDragAndDrop = (lane: LaneMoves, pending: boolean) => {
  const dragRevision = useRef(lane.revision);

  const { dragAndDropHooks } = useDragAndDrop<BoardCard>({
    isDisabled: pending,
    getItems: (_keys, items) => {
      dragRevision.current = lane.revision;

      return items.map((card) => ({
        [CARD_TYPE]: JSON.stringify({
          id: card.id,
          revision: lane.revision,
          column: lane.column,
          beforeId: null,
        }),
        'text/plain': card.title,
      }));
    },
    acceptedDragTypes: [CARD_TYPE],
    getAllowedDropOperations: () => ['move'],
    getDropOperation: () => 'move',
    onReorder: (event) => {
      const keys = Array.from(event.keys);

      if (keys.length === 1 && keys[0] !== undefined)
        move(
          lane,
          String(keys[0]),
          dragRevision.current,
          event.target.key,
          event.target.dropPosition,
        );
    },
    onInsert: (event) => {
      void readDrop(lane, event.items, event.target.key, event.target.dropPosition);
    },
    onRootDrop: (event) => {
      void readDrop(lane, event.items);
    },
    renderDropIndicator: (target) => (
      <DropIndicator className="board-drop-indicator" target={target} />
    ),
  });

  return dragAndDropHooks;
};

export const BoardLane: FC<BoardLaneProps> = ({
  column,
  cards,
  dashboard,
  pending,
  onMove,
  onEdit,
  onSelect,
  onDeleted,
}) => {
  const lane: LaneMoves = {
    cards,
    column,
    onMove,
    revision: dashboard.boardPlanning?.revision ?? 0,
  };

  const dragAndDropHooks = useLaneDragAndDrop(lane, pending);

  return (
    <Column label={column} heading={column} count={cards.length}>
      <BoardCardList
        label={`${column} tickets`}
        cards={cards}
        idOf={(card) => card.id}
        textOf={(card) => card.title}
        dragAndDropHooks={dragAndDropHooks}
        empty="No tasks · Drop a ticket here"
        onOpen={(id) => {
          const card = cards.find((item) => item.id === id);

          if (card) onSelect(card.ticket?.key ?? card.id);
        }}
        // The lane holds the cards in order, so a card at the top or bottom redraws as they move.
        dependencies={[lane, pending, dashboard, onEdit, onSelect, onDeleted]}
      >
        {(card) => (
          <>
            <BoardMoveControls
              name={card.title}
              pending={pending}
              moves={[
                { id: 'up', label: 'Move up', isDisabled: cards[0]?.id === card.id },
                { id: 'down', label: 'Move down', isDisabled: cards.at(-1)?.id === card.id },
                ...BOARD_COLUMNS.filter((other) => other !== column).map((other) => ({
                  id: other,
                  label: `Move to ${other}`,
                })),
              ]}
              onMove={(key) => moveTo(lane, card, key)}
            />
            <TaskCard
              card={card}
              dashboard={dashboard}
              moveMenu={moveMenu(lane, pending, card)}
              onEdit={onEdit}
              onSelect={onSelect}
              onDeleted={onDeleted}
            />
          </>
        )}
      </BoardCardList>
    </Column>
  );
};
