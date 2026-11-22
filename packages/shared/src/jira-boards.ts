// Picking a Jira board and mapping its columns to Visor's stages.
import * as z from 'zod/mini';

import {
  boardColumns,
  JIRA_STAGES,
  type JiraBoard,
  JiraBoardIdSchema,
  JiraBoardSchema,
  type JiraMapping,
  type JiraStage,
  type JiraStatusCategory,
  JiraStatusIdSchema,
} from './jira-panel';

/** A board in Jira's list, with the project it belongs to. */
export const JiraBoardSummarySchema = z.object({
  id: JiraBoardIdSchema,
  name: z.string(),
  /** `scrum`, `kanban` or `simple`. */
  type: z.string(),
  project: z.optional(z.object({ key: z.string(), name: z.string() })),
});

export type JiraBoardSummary = z.infer<typeof JiraBoardSummarySchema>;

export const JiraBoardListSchema = z.object({
  boards: z.array(JiraBoardSummarySchema),
  /** False when Jira has more boards than one read lists, so finding one searches Jira. */
  complete: z.boolean(),
  /** When Visor last read the boards and their columns from Jira. */
  readAt: z.string(),
  /** Saved boards a refresh couldn't read, which keep what was saved. */
  failed: z.optional(z.array(z.string())),
});

export type JiraBoardList = z.infer<typeof JiraBoardListSchema>;

/** A board as Visor opened it, with the statuses whose stage was only a guess from its category. */
export const JiraBoardOpenedSchema = z.object({
  board: JiraBoardSchema,
  unsure: z.array(JiraStatusIdSchema),
});

export type JiraBoardOpened = z.infer<typeof JiraBoardOpenedSchema>;

/** The site and account Visor reads Jira as, from the jira CLI's login and the API token. */
export const JiraConnectionSchema = z.object({
  connected: z.boolean(),
  site: z.optional(z.string()),
  account: z.optional(
    z.object({ name: z.string(), email: z.optional(z.string()), avatar: z.optional(z.string()) }),
  ),
  error: z.optional(z.string()),
});

export type JiraConnection = z.infer<typeof JiraConnectionSchema>;

/** The board saved with Jira's id `id`: the default, or one opened before. */
export const savedBoard = (
  { jiraBoard, jiraBoards = [] }: { jiraBoard: JiraBoard; jiraBoards?: JiraBoard[] },
  id?: number | null,
) => (id == null ? undefined : [jiraBoard, ...jiraBoards].find((board) => board.id === id));

/** A status as Jira's board configuration lists it, with its category for guessing a stage. */
export type JiraStatusRead = { id: string; name: string; category?: JiraStatusCategory };

/** A board as read from Jira, before Visor maps it. */
export type JiraBoardRead = Omit<JiraBoard, 'columns' | 'stages' | 'id'> & {
  id: number;
  columns: { name: string; statuses: JiraStatusRead[] }[];
  /** Jira didn't answer whether the board keeps a backlog, so the one saved stands. */
  backlogUnread?: true;
};

/** The names Jira's common workflows give their steps. */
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

/** The stage each Jira status category guesses. */
export const CATEGORY_STAGES: Record<JiraStatusCategory, JiraStage> = {
  new: 'new',
  indeterminate: 'building',
  done: 'done',
};

/** A stage from the common status names, which Visor is sure of; none for a name it doesn't know. */
export const namedStage = (name: string) => COMMON_STAGES.get(name.trim().toLowerCase());

/** A status's stage from its name, then its Jira category, which is only a guess. */
export const guessStage = (name: string, category?: JiraStatusCategory) => {
  const named = namedStage(name);

  if (named) return { stage: named, sure: true };

  return { stage: category ? CATEGORY_STAGES[category] : 'new', sure: false } as const;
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

/**
 * The board from Jira's latest read, keeping the mapping saved for it by status id. A board Visor
 * hasn't mapped gets a guess for each status, and says which guesses it isn't sure of.
 */
export const reconcileBoard = (read: JiraBoardRead, saved?: JiraBoard): JiraBoardOpened => {
  const statuses = read.columns.flatMap((column) => column.statuses);

  const backlog = read.backlogUnread ? saved?.backlog : read.backlog;

  const base = {
    id: read.id,
    name: read.name,
    projectKeys: read.projectKeys,
    ...(backlog ? { backlog } : {}),
  };

  if (saved)
    return { board: { ...base, columns: columnsOf(read), stages: saved.stages }, unsure: [] };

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

// Whether every status in the column is mapped to To do.
const allNew = (board: JiraBoard, { statuses }: JiraBoard['columns'][number]) =>
  statuses.length > 0 && statuses.every(({ id }) => board.stages[id] === 'new');

/**
 * The column that's the board's backlog, by name: the one Jira says it keeps, else a first column
 * named Backlog, or one whose statuses are all To do with another To do column after it. None when
 * the board shows no other column, so hiding it never empties the board.
 */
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

export type BoardWarning =
  | { kind: 'unmapped'; column: string; statuses: string[] }
  | { kind: 'uncovered'; stage: JiraStage; removed: boolean };

/**
 * What the mapping is missing: columns with a status Visor hasn't mapped, which it won't start or
 * wait on, and stages left without a status, like one whose column left the board.
 */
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

  for (const [id, place] of Object.entries(board.stages))
    (present.has(id) ? covered : lost).add(place);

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
