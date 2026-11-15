import { BOARD_COLUMNS, type BoardColumn } from '@visor/shared/tasks/task-board';
import { hasFields, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import type { RefObject } from 'react';
import { useStore } from 'zustand';

import { useCardHeights } from '@/web/board/card-heights';

/** Each lane's cards as they last showed, by height in CSS pixels; 0 for one not measured. */
type Lanes = { cards: Partial<Record<BoardColumn, number[]>> };

const isHeights = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every((height) => typeof height === 'number' && Number.isFinite(height) && height >= 0);

const unmeasured = (count: number) => Array.from({ length: count }, () => 0);

// The cards each lane last showed on this device, each as tall as it was. Before the board has ever
// shown here, a few in each, uneven so the board doesn't look stamped out.
const lanes = persistedStore<Lanes>({
  key: 'visor:board:lanes',
  defaults: {
    cards: {
      Backlog: unmeasured(3),
      Ready: unmeasured(2),
      'In progress': unmeasured(1),
      Review: unmeasured(2),
      Blocked: unmeasured(1),
      Done: unmeasured(3),
    },
  },
  accept: (value): value is Lanes =>
    hasFields<Lanes>(value, { cards: (field) => isRecordOf(field, isHeights) }),
});

// Past these, a lane's bones already run off the screen.
const MOST_CARDS = 8;

/** The card bones each lane holds while the board loads, each as tall as its card was, if known. */
export const useLaneBones = () => {
  const cards = useStore(lanes, (state) => state.cards);

  return (column: BoardColumn) => (cards[column] ?? []).slice(0, MOST_CARDS);
};

/**
 * Keeps each lane's cards and their heights, so the next visit's bones are as many and as tall.
 * `board` holds the lanes in `BOARD_COLUMNS`' order.
 */
export const useRememberLanes = (board: RefObject<HTMLElement | null>) => {
  // The store lives outside React, so what it keeps follows the cards as they change.
  useCardHeights(board, (heights) => {
    const cards: Lanes['cards'] = Object.fromEntries(
      BOARD_COLUMNS.map((column, index) => [column, heights[index] ?? []]),
    );

    if (JSON.stringify(cards) !== JSON.stringify(lanes.getState().cards)) lanes.setState({ cards });
  });
};
