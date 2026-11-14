import type { Context } from '@earendil-works/chord/context';
import type { Conversation } from '@earendil-works/pi-durable';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import {
  BOARD_COLUMNS,
  type BoardCard,
  boardCards,
  type BoardPlanning,
  emptyBoardPlanning,
  type MoveBoardCardInput,
  MoveBoardCardInputSchema,
} from '@visor/shared/tasks/task-board';
import type { WorkflowConfig } from '@visor/shared/workflow-config';

import { readTickets } from '@/server/conversations/tickets';
import { JiraDoc } from '@/server/jira/jira';
import { BoardDoc } from '@/server/workflow/documents';

import { LocalTasksDoc, publicLocalTask } from './documents';

type BoardPlanningOptions = {
  root: () => Conversation;
  context: Context;
  workflow: () => Promise<WorkflowConfig>;
};

const planningSnapshot = (planning: BoardPlanning): BoardPlanning => ({
  revision: planning.revision,
  columns: { ...planning.columns },
  order: Object.fromEntries(
    Object.entries(planning.order).map(([column, ids]) => [column, [...ids]]),
  ),
});

const requireBoardCards = (raw: MoveBoardCardInput, missing: (id: string) => boolean) => {
  for (const id of [raw.id, ...(raw.beforeId ? [raw.beforeId] : [])])
    if (missing(id)) throw new WorkflowControlError('invalid-request', 'Board card not found.');
};

const placeCard = (cards: BoardCard[], raw: MoveBoardCardInput) => {
  const card = cards.find((item) => item.id === raw.id);
  const target = cards.filter((item) => item.column === raw.column && item.id !== raw.id);

  const index =
    raw.beforeId === null ? target.length : target.findIndex((item) => item.id === raw.beforeId);

  if (!card || index < 0)
    throw new WorkflowControlError(
      'stale',
      'The destination changed. Refresh before moving this card again.',
    );

  target.splice(index, 0, card);

  return { card, target };
};

const unchangedPlacement = (
  cards: BoardCard[],
  card: BoardCard,
  target: BoardCard[],
  raw: MoveBoardCardInput,
) => {
  const previous = cards.filter((item) => item.column === raw.column).map((item) => item.id);

  return (
    card.column === raw.column &&
    previous.length === target.length &&
    previous.every((id, position) => target[position]?.id === id)
  );
};

const movedPlanning = (
  planning: BoardPlanning,
  cards: BoardCard[],
  card: BoardCard,
  target: BoardCard[],
  raw: MoveBoardCardInput,
): BoardPlanning => {
  const columns = { ...planning.columns };
  const visibleIds = new Set(cards.map((item) => item.id));

  for (const id of Object.keys(columns)) {
    if (!visibleIds.has(id)) delete columns[id];
  }

  // Reordering changes priority, not whether the card follows its runtime lane.
  if (card.column !== raw.column) columns[raw.id] = raw.column;

  return {
    revision: planning.revision + 1,
    columns,
    order: Object.fromEntries(
      BOARD_COLUMNS.map((column) => [
        column,
        column === raw.column
          ? target.map((item) => item.id)
          : cards
              .filter((item) => item.column === column && item.id !== raw.id)
              .map((item) => item.id),
      ]),
    ),
  };
};

export const parseBoardMove = (input: unknown) =>
  parseRequest(
    MoveBoardCardInputSchema,
    input,
    'Provide a card, lane, insertion anchor and current board revision.',
  );

const moveBoardCard = async (
  options: BoardPlanningOptions,
  raw: MoveBoardCardInput,
  context: Context,
) => {
  const root = options.root();
  const workflow = await options.workflow();

  return root.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, root.id);
    const { candidates } = await tx.doc(JiraDoc, root.id);
    const planning = board.planning ?? emptyBoardPlanning();

    if (planning.revision !== raw.revision)
      throw new WorkflowControlError(
        'stale',
        'The board changed. Refresh before moving this card again.',
      );

    const local = await tx.doc(LocalTasksDoc, root.id);

    requireBoardCards(
      raw,
      (id) =>
        !local.tasks[id] &&
        !board.tickets[id] &&
        !candidates?.some((candidate) => candidate.key === id),
    );

    const cards = boardCards({
      tickets: await readTickets(tx, board.tickets, workflow),
      localTasks: Object.values(local.tasks).map(publicLocalTask),
      boardPlanning: planning,
      jira: { candidates },
    });

    const { card, target } = placeCard(cards, raw);

    context.abortSignal?.throwIfAborted();

    if (unchangedPlacement(cards, card, target, raw)) return planningSnapshot(planning);

    if (planning.revision >= Number.MAX_SAFE_INTEGER)
      throw new WorkflowControlError('unavailable', 'The board revision limit has been reached.');

    board.planning = movedPlanning(planning, cards, card, target, raw);

    return planningSnapshot(board.planning);
  }, context);
};

export const createBoardPlanningActions = (options: BoardPlanningOptions) => ({
  moveBoardCard: (input: MoveBoardCardInput, context = options.context) =>
    moveBoardCard(options, input, context),
});
