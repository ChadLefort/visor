import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { recentShapes } from '~/web/shared/remembered-heights';

const RememberedBoardSchema = z.object({
  key: z.string(),
  columns: z.record(z.string(), z.number()),
  people: z.array(z.string()),
});

export type BoardShape = Omit<z.infer<typeof RememberedBoardSchema>, 'key'>;

export const UNASSIGNED = 'Unassigned';

export const FIRST_BOARD: BoardShape = {
  columns: {},
  people: [UNASSIGNED, 'Alex', 'Chris', 'Dana', 'Sam'],
};

const boardShapes = recentShapes('visor:jira:board-shapes', RememberedBoardSchema);

export const useBoardShape = (board: string): BoardShape | undefined =>
  useStore(boardShapes.store, ({ shapes }) => shapes.find((item) => item.key === board));

export const rememberBoard = (board: string, loaded: BoardShape) =>
  boardShapes.remember({ key: board, ...loaded });

export const boardKey = (board: JiraBoard) =>
  board.id === undefined ? 'built-in' : String(board.id);

export const cardHeights = (board: JiraBoard, column: string) =>
  `jira:${boardKey(board)}:${column}`;
