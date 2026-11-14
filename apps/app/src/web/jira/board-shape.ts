import type { JiraBoard } from '@visor/shared/jira-panel';
import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

// What each Jira board looked like the last time it loaded on this device, so the next visit's
// skeleton has as many cards in each column and the same filters, and the board lands still.

const BoardShapeSchema = z.object({
  /** How many cards each column held, by its title. */
  columns: z.record(z.string(), z.number()),
  /** The person chips' names, which set their widths. */
  people: z.array(z.string()),
  /** The issue type menu showed. */
  types: z.boolean(),
  /** How many issues the hidden backlog held. */
  backlog: z.number(),
});

export type BoardShape = z.infer<typeof BoardShapeSchema>;

const BoardShapesSchema = z.object({ boards: z.record(z.string(), BoardShapeSchema) });

type BoardShapes = z.infer<typeof BoardShapesSchema>;

const BOARDS = 10;

/** Before a board has loaded here: a few people on it, with type to filter by. */
export const FIRST_BOARD: BoardShape = {
  columns: {},
  people: ['Unassigned', 'Alex', 'Chris', 'Dana', 'Sam'],
  types: true,
  backlog: 0,
};

const boardShapes = persistedStore<BoardShapes>({
  key: 'visor:jira:board-shapes',
  defaults: { boards: {} },
  accept: (value): value is BoardShapes => BoardShapesSchema.safeParse(value).success,
});

/** The board as this device last saw it, if it has. */
export const useBoardShape = (board: string): BoardShape | undefined =>
  useStore(boardShapes, (state) => state.boards[board]);

/** Keeps what loaded for the next visit's skeleton, for the few boards used last. */
export const rememberBoard = (board: string, shape: BoardShape) => {
  const { boards } = boardShapes.getState();

  if (JSON.stringify(boards[board]) === JSON.stringify(shape)) return;

  const others = Object.entries(boards).filter(([key]) => key !== board);

  boardShapes.setState({
    boards: Object.fromEntries([[board, shape], ...others.slice(0, BOARDS - 1)]),
  });
};

/** The board's key among the shapes: its Jira id, or the built-in board's own. */
export const boardKey = (board: JiraBoard) =>
  board.id === undefined ? 'built-in' : String(board.id);
