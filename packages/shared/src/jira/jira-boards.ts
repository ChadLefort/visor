import * as z from 'zod/mini';

import {
  boardColumns,
  boardLanes,
  JIRA_END_STAGES,
  JIRA_STAGES,
  JiraBoardIdSchema,
  JiraBoardSchema,
  jiraCardsJql,
  JiraStatusIdSchema,
} from './jira-panel';
import type { JiraBoard, JiraLane, JiraMapping, JiraStage, JiraStatusCategory } from './jira-panel';

export const JiraBoardSummarySchema = z.object({
  id: JiraBoardIdSchema,
  name: z.string(),
  type: z.string(),
  project: z.optional(z.object({ key: z.string(), name: z.string() })),
});

export type JiraBoardSummary = z.infer<typeof JiraBoardSummarySchema>;

export const JIRA_BOARD_TYPES: Record<string, string> = {
  scrum: 'Scrum',
  kanban: 'Kanban',
  simple: 'Simple',
};

export const boardMatches = (board: JiraBoardSummary, query: string) =>
  `${board.name} ${board.project?.key ?? ''} ${board.project?.name ?? ''}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

export const groupBoards = (boards: JiraBoardSummary[]) => {
  const groups = new Map<string, { key: string; name: string; boards: JiraBoardSummary[] }>();

  for (const board of boards) {
    const key = board.project?.key ?? '';

    const group = groups.get(key) ?? {
      key,
      name: board.project?.name ?? 'Other boards',
      boards: [],
    };

    group.boards.push(board);
    groups.set(key, group);
  }

  return [...groups.values()].sort((a, b) => Number(!a.key) - Number(!b.key));
};

export const JiraBoardListSchema = z.object({
  boards: z.array(JiraBoardSummarySchema),
  /** False when Jira has more boards than one read lists, so finding one searches Jira. */
  complete: z.boolean(),
  readAt: z.string(),
  failed: z.optional(z.array(z.string())),
});

export type JiraBoardList = z.infer<typeof JiraBoardListSchema>;

export const JiraBoardOpenedSchema = z.object({
  board: JiraBoardSchema,
  unsure: z.array(JiraStatusIdSchema),
});

export type JiraBoardOpened = z.infer<typeof JiraBoardOpenedSchema>;

export const JiraConnectionSchema = z.object({
  connected: z.boolean(),
  site: z.optional(z.string()),
  account: z.optional(
    z.object({ name: z.string(), email: z.optional(z.string()), avatar: z.optional(z.string()) }),
  ),
  error: z.optional(z.string()),
});

export type JiraConnection = z.infer<typeof JiraConnectionSchema>;

export const savedBoard = (
  { jiraBoard, jiraBoards = [] }: { jiraBoard: JiraBoard; jiraBoards?: JiraBoard[] },
  id?: number | null,
) =>
  id === null || id === undefined
    ? undefined
    : [jiraBoard, ...jiraBoards].find((board) => board.id === id);

export type JiraStatusRead = { id: string; name: string; category?: JiraStatusCategory };

export type JiraBoardRead = Omit<JiraBoard, 'columns' | 'stages' | 'id'> & {
  id: number;
  columns: { name: string; statuses: JiraStatusRead[] }[];
  backlogUnread?: true;
};

export const COMMON_STAGES = new Map<string, JiraStage>([
  ['to do', 'new'],
  ['backlog', 'new'],
  ['open', 'new'],
  ['ready for dev', 'new'],
  ['selected for development', 'new'],
  ['on-deck', 'new'],
  ['in progress', 'building'],
  ['developing', 'building'],
  ['in development', 'building'],
  ['blocked', 'building'],
  ['code review', 'review'],
  ['in review', 'review'],
  ['reviewing', 'review'],
  ['testing', 'testing'],
  ['in qa', 'testing'],
  ['qa', 'testing'],
  ['passed qa', 'approved'],
  ['qa passed', 'approved'],
  ['ready to deploy', 'merged'],
  ['ready to release', 'merged'],
  ['done', 'done'],
  ['closed', 'done'],
  ['resolved', 'done'],
  ["won't do", 'stopped'],
  ["won't fix", 'stopped'],
  ['cancelled', 'stopped'],
  ['canceled', 'stopped'],
  ['rejected', 'stopped'],
]);

export const CATEGORY_STAGES: Record<JiraStatusCategory, JiraStage> = {
  new: 'new',
  indeterminate: 'building',
  done: 'done',
};

const namedStage = (name: string) => COMMON_STAGES.get(name.trim().toLowerCase());

export const guessStage = (name: string, category?: JiraStatusCategory) => {
  const named = namedStage(name);

  if (named) return { stage: named, sure: true };

  return { stage: category ? CATEGORY_STAGES[category] : 'new', sure: false } as const;
};

export const statusStage = (status: string, board: JiraBoard, category?: JiraStatusCategory) => {
  const name = status.trim().toLowerCase();

  return (
    boardLanes(board).find((lane) => lane.name.toLowerCase() === name)?.stage ??
    guessStage(name, category).stage
  );
};

// Done and Stopped both end a ticket, so neither comes after the other.
const stageRank = (stage: JiraStage) =>
  Math.min(JIRA_STAGES.indexOf(stage), JIRA_STAGES.indexOf('done'));

type Guess = { id: string; stage: JiraStage; sure: boolean };

/**
 * A board's columns run in the order a ticket moves, so a guess from a category alone never goes
 * back before a status to its left. Ready to Test after In Review isn't Building just because Jira
 * calls it in progress.
 */
const keepOrder = (guesses: Guess[]) => {
  let floor: JiraStage = 'new';

  return guesses.map((guess) => {
    const stage = guess.sure || stageRank(guess.stage) >= stageRank(floor) ? guess.stage : floor;

    if (stageRank(stage) > stageRank(floor)) floor = stage;

    return { ...guess, stage };
  });
};

const columnsOf = (read: JiraBoardRead) =>
  read.columns.map(({ name, statuses }) => ({
    name,
    statuses: statuses.map(({ id, name: status }) => ({ id, name: status })),
  }));

export const reconcileBoard = (read: JiraBoardRead, saved?: JiraBoard): JiraBoardOpened => {
  const statuses = read.columns.flatMap((column) => column.statuses);

  const backlog = read.backlogUnread ? saved?.backlog : read.backlog;

  const base = {
    id: read.id,
    name: read.name,
    projectKeys: read.projectKeys,
    ...(backlog ? { backlog } : {}),
  };

  if (saved) {
    return { board: { ...base, columns: columnsOf(read), stages: saved.stages }, unsure: [] };
  }

  const guesses = keepOrder(
    statuses.map((status) => ({ id: status.id, ...guessStage(status.name, status.category) })),
  );

  return {
    board: {
      ...base,
      columns: columnsOf(read),
      stages: Object.fromEntries(guesses.map(({ id, stage }) => [id, stage])),
    },
    unsure: guesses.flatMap(({ id, sure }) => (sure ? [] : [id])),
  };
};

const allNew = (board: JiraBoard, { statuses }: JiraBoard['columns'][number]) =>
  statuses.length > 0 && statuses.every(({ id }) => board.stages[id] === 'new');

export const boardBacklog = (board: JiraBoard) => {
  const shown = boardColumns(board).map(({ name }) => name);
  const [first] = board.columns;

  if (shown.length < 2) return undefined;

  if (board.backlog) return shown.includes(board.backlog) ? board.backlog : undefined;

  if (!first || !shown.includes(first.name)) return undefined;

  const named = first.name.trim().toLowerCase() === 'backlog';

  const waiting =
    allNew(board, first) && board.columns.slice(1).some((column) => allNew(board, column));

  return named || waiting ? first.name : undefined;
};

const FINISHED = new Set<JiraStage>(JIRA_END_STAGES);

const MINE = ' AND assignee = currentUser()';

export const jiraLinkSuggestionsJql = (board: JiraBoard) => {
  const backlog = boardBacklog(board);
  const lanes = boardLanes(board);
  const waiting = (lane: JiraLane) => lane.column === backlog;
  const finished = (lane: JiraLane) => !waiting(lane) && lane.stage && FINISHED.has(lane.stage);

  const tiers: [JiraLane[], string][] = [
    [lanes.filter((lane) => !waiting(lane) && !finished(lane)), MINE],
    [lanes.filter(waiting), ''],
    [lanes.filter(finished), MINE],
  ];

  return tiers.flatMap(([held, who]) =>
    held.length ? [`${jiraCardsJql(board, held)}${who} ORDER BY rank`] : [],
  );
};

export type BoardWarning =
  | { kind: 'unmapped'; column: string; statuses: string[] }
  | { kind: 'uncovered'; stage: JiraStage; removed: boolean };

export const boardWarnings = (board: JiraBoard): BoardWarning[] => {
  const present = new Set(board.columns.flatMap(({ statuses }) => statuses.map(({ id }) => id)));

  const unmapped = board.columns.flatMap(({ name, statuses }): BoardWarning[] => {
    const missing = statuses.filter(({ id }) => !Object.hasOwn(board.stages, id));

    return missing.length
      ? [{ kind: 'unmapped', column: name, statuses: missing.map((item) => item.name) }]
      : [];
  });

  const covered = new Set<JiraMapping>();
  const lost = new Set<JiraMapping>();

  for (const [id, place] of Object.entries(board.stages)) {
    (present.has(id) ? covered : lost).add(place);
  }

  // Intake starts tickets from a building lane, so the board always needs one.
  const needed: JiraStage[] = [
    ...new Set<JiraStage>([
      'building',
      ...[...lost].filter((place): place is JiraStage => place !== 'ignore'),
    ]),
  ];

  const uncovered = needed.flatMap((stage): BoardWarning[] =>
    covered.has(stage) ? [] : [{ kind: 'uncovered', stage, removed: lost.has(stage) }],
  );

  return [...unmapped, ...uncovered];
};
