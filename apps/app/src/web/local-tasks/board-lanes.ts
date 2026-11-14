import { BOARD_COLUMNS, type BoardColumn } from '@visor/shared/tasks/task-board';
import { hasFields, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

type Lanes = { cards: Partial<Record<BoardColumn, number>> };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

// How many cards each lane last showed on this device. Before the board has ever shown here, a few
// in each, uneven so the board doesn't look stamped out.
const lanes = persistedStore<Lanes>({
  key: 'visor:board:lanes',
  defaults: { cards: { Backlog: 3, Ready: 2, 'In progress': 1, Review: 2, Blocked: 1, Done: 3 } },
  accept: (value): value is Lanes =>
    hasFields<Lanes>(value, { cards: (field) => isRecordOf(field, isCount) }),
});

// Past these, a lane's bones already run off the screen.
const MOST_CARDS = 8;

/** How many card bones each lane holds while the board loads. */
export const useLaneBones = () => {
  const cards = useStore(lanes, (state) => state.cards);

  return (column: BoardColumn) => Math.min(cards[column] ?? 0, MOST_CARDS);
};

/** Keeps how many cards each lane shows, so the next visit's bones are as many. */
export const useRememberLanes = (shown: { column: BoardColumn }[]) => {
  const counts: Lanes['cards'] = Object.fromEntries(
    BOARD_COLUMNS.map((column) => [column, shown.filter((card) => card.column === column).length]),
  );

  // The store lives outside React, so what it keeps follows the lanes as they change.
  useEffect(() => {
    if (JSON.stringify(counts) !== JSON.stringify(lanes.getState().cards))
      lanes.setState({ cards: counts });
  }, [counts]);
};
