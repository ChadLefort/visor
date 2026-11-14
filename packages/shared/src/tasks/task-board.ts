import * as z from 'zod/mini';

import type { Dashboard } from '../dashboard';
import type { Ticket } from '../types';
import { isTaskKey, type LocalTask } from './local-tasks';

export const BOARD_COLUMNS = [
  'Backlog',
  'Ready',
  'In progress',
  'Review',
  'Blocked',
  'Done',
] as const;

export const BoardColumnSchema = z.enum(BOARD_COLUMNS);

export type BoardColumn = z.infer<typeof BoardColumnSchema>;

const RevisionSchema = z.int().check(z.gte(0));
const CardIdSchema = z.string().check(z.maxLength(100), z.refine(isTaskKey));
const MAX_CARDS = 20000;

// A card sits in one place in the order at most.
const placedOnce = (order: Partial<Record<BoardColumn, string[]>>) => {
  const ids = Object.values(order).flat();

  return new Set(ids).size === ids.length;
};

export const BoardPlanningSchema = z.object({
  revision: RevisionSchema,
  order: z
    .partialRecord(BoardColumnSchema, z.array(CardIdSchema).check(z.maxLength(MAX_CARDS)))
    .check(z.refine(placedOnce)),
  columns: z
    .record(CardIdSchema, BoardColumnSchema)
    .check(z.refine((columns) => Object.keys(columns).length <= MAX_CARDS)),
});

export type BoardPlanning = z.infer<typeof BoardPlanningSchema>;

export const MoveBoardCardInputSchema = z
  .strictObject({
    revision: RevisionSchema,
    id: CardIdSchema,
    column: BoardColumnSchema,
    beforeId: z.nullable(CardIdSchema),
  })
  .check(z.refine(({ id, beforeId }) => beforeId !== id));

export type MoveBoardCardInput = z.infer<typeof MoveBoardCardInputSchema>;

export const emptyBoardPlanning = (): BoardPlanning => ({ revision: 0, order: {}, columns: {} });

export type BoardCard = {
  id: string;
  title: string;
  source: 'jira' | 'local';
  kind: Ticket['kind'];
  column: BoardColumn;
  defaultColumn?: BoardColumn;
  task?: LocalTask;
  ticket?: Ticket;
  candidate?: { key: string; summary: string };
};

export const runtimeColumn = (status: Ticket['status']): BoardColumn => {
  switch (status) {
    case 'approval':
    case 'waiting':
      return 'Review';
    case 'completed':
      return 'Done';
    case 'blocked':
    case 'stopped':
      return 'Blocked';
    case 'running':
      return 'In progress';
  }
};

// Only the Jira candidates become cards, so a caller without the rest of Jira's state can pass them.
type CardSources = Pick<Dashboard, 'tickets' | 'localTasks'> & {
  jira: Pick<Dashboard['jira'], 'candidates'>;
};

const defaultCards = (dashboard: CardSources) => {
  const tasks = (dashboard.localTasks ?? []).toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  const tickets = dashboard.tickets.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  const ticketKeys = new Set(tickets.map((ticket) => ticket.key));

  const cards = tickets.map((ticket): BoardCard => ({
    id: ticket.key,
    title: ticket.summary,
    source: ticket.source,
    kind: ticket.kind,
    column: runtimeColumn(ticket.status),
    ticket,
    task: tasks.find((task) => (task.ticketKey ?? task.id) === ticket.key),
  }));

  // A task whose run is archived is listed under the Board's Archived, not as a card to start.
  for (const task of tasks) {
    if (task.archived || ticketKeys.has(task.ticketKey ?? task.id)) continue;

    cards.push({
      id: task.id,
      title: task.title,
      source: 'local',
      kind: task.repository ? 'coding' : 'general',
      column: task.planning === 'ready' ? 'Ready' : 'Backlog',
      task,
    });
  }

  for (const candidate of dashboard.jira.candidates ?? []) {
    if (ticketKeys.has(candidate.key)) continue;

    cards.push({
      id: candidate.key,
      title: candidate.summary,
      source: 'jira',
      kind: 'coding',
      column: 'Ready',
      candidate,
    });
  }

  return cards;
};

export const boardCards = (
  dashboard: CardSources & Pick<Dashboard, 'boardPlanning'>,
): BoardCard[] => {
  const cards = defaultCards(dashboard);
  const planning = dashboard.boardPlanning;

  if (!planning) return cards;

  const positions = new Map(
    BOARD_COLUMNS.flatMap((column) =>
      (planning.order[column] ?? []).map((id, index) => [`${column}:${id}`, index] as const),
    ),
  );

  return cards
    .map((card) => ({
      ...card,
      defaultColumn: card.column,
      column: planning.columns[card.id] ?? card.column,
    }))
    .sort(
      (a, b) =>
        (positions.get(`${a.column}:${a.id}`) ?? Number.MAX_SAFE_INTEGER) -
        (positions.get(`${b.column}:${b.id}`) ?? Number.MAX_SAFE_INTEGER),
    );
};
