// What the Jira view shows: the configured board, search results and an issue's page.
import * as z from 'zod/mini';

/** What a board lane means to Visor, the same steps a pull request goes through. */
export const JIRA_STAGES = [
  'new',
  'building',
  'review',
  'testing',
  'approved',
  'merged',
  'done',
  'stopped',
] as const;

export type JiraStage = (typeof JIRA_STAGES)[number];

export const JiraProjectKeySchema = z.string().check(z.regex(/^[A-Z][A-Z0-9]{0,9}$/));

// Quoted into JQL, so no quotes, backslashes or control characters.
export const JiraStatusNameSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(60), z.regex(/^[^"\\\p{Cc}]+$/u));

const JiraNameSchema = z.string().check(z.minLength(1), z.maxLength(100), z.regex(/^[^\p{Cc}]+$/u));

export const JiraStatusIdSchema = z.string().check(z.regex(/^\d{1,20}$/));

export const JiraBoardIdSchema = z.int().check(z.positive(), z.lte(2 ** 53 - 1));

/** Where Visor puts a status: one of its stages, or off its board with `ignore`. */
export const JIRA_MAPPINGS = [...JIRA_STAGES, 'ignore'] as const;

export type JiraMapping = (typeof JIRA_MAPPINGS)[number];

export const JiraBoardStatusSchema = z.object({
  id: JiraStatusIdSchema,
  name: JiraStatusNameSchema,
});

/** A column of the board and the statuses it holds, as Jira's board configuration lists them. */
export const JiraColumnSchema = z.object({
  name: JiraNameSchema,
  statuses: z.array(JiraBoardStatusSchema).check(z.maxLength(30)),
});

export type JiraColumn = z.infer<typeof JiraColumnSchema>;

/**
 * A board Visor works from: its projects, whose keys name tickets and branches, its columns in
 * order, and each status's place, keyed by Jira status id so renaming one keeps it. A status with
 * no entry is new to Visor: its tickets show, but nothing starts or waits on them.
 */
export const JiraBoardSchema = z
  .object({
    /** Jira's id for the board; the built-in board isn't read from Jira and has none. */
    id: z.optional(JiraBoardIdSchema),
    name: JiraNameSchema,
    projectKeys: z.array(JiraProjectKeySchema).check(z.minLength(1), z.maxLength(20)),
    columns: z.array(JiraColumnSchema).check(z.minLength(1), z.maxLength(30)),
    stages: z.record(JiraStatusIdSchema, z.enum(JIRA_MAPPINGS)),
    /** The column Jira keeps as the board's backlog, when Jira says it has one. */
    backlog: z.optional(JiraNameSchema),
  })
  .check(
    z.refine(({ stages }) => Object.keys(stages).length <= 300, 'Map up to 300 statuses.'),
    z.refine(
      ({ columns, stages }) =>
        columns.some(({ statuses }) => statuses.some(({ id }) => stages[id] !== 'ignore')),
      'Show at least one status on the board.',
    ),
  );

export type JiraBoard = z.infer<typeof JiraBoardSchema>;

const status = (id: string, name: string) => ({ id, name });

/**
 * The statuses a new Jira software project starts with. It isn't read from Jira, so its status ids
 * are placeholders until a board is picked from Jira.
 */
export const DEFAULT_JIRA_BOARD: JiraBoard = {
  name: 'Default board',
  projectKeys: ['PROJ'],
  columns: [
    { name: 'To Do', statuses: [status('1', 'To Do')] },
    { name: 'In Progress', statuses: [status('2', 'In Progress')] },
    { name: 'In Review', statuses: [status('3', 'In Review')] },
    { name: 'Done', statuses: [status('4', 'Done')] },
  ],
  stages: { 1: 'new', 2: 'building', 3: 'review', 4: 'done' },
};

/** A status Visor shows, in board order, with its column and the stage it stands for, if any. */
export type JiraLane = { id: string; name: string; column: string; stage?: JiraStage };

/** The board's statuses Visor shows, in board order; ignored ones are left out. */
export const boardLanes = ({ columns, stages }: JiraBoard): JiraLane[] =>
  columns.flatMap((column) =>
    column.statuses.flatMap((item) => {
      const stage = stages[item.id];

      if (stage === 'ignore') return [];

      return [{ ...item, column: column.name, ...(stage ? { stage } : {}) }];
    }),
  );

/** The columns Visor shows, each with its lanes; a column whose statuses are all ignored is left out. */
export const boardColumns = (board: JiraBoard) => {
  const lanes = boardLanes(board);

  return board.columns.flatMap(({ name }) => {
    const held = lanes.filter((lane) => lane.column === name);

    return held.length ? [{ name, lanes: held }] : [];
  });
};

/** The names of the statuses Visor shows, in board order. */
export const boardStatusNames = (board: JiraBoard) => boardLanes(board).map(({ name }) => name);

// A board read from Jira matches a status by its id, so one renamed in Jira still matches. The
// built-in board's ids are placeholders, so it matches by name.
const byId = (board: JiraBoard) => board.id !== undefined;

/** Whether an issue is in the lane: by status id on a board from Jira, else by name. */
export const onLane = (
  board: JiraBoard,
  lane: Pick<JiraLane, 'id' | 'name'>,
  { status, statusId }: { status: string; statusId?: string },
) => (byId(board) && statusId ? statusId === lane.id : status === lane.name);

/** The stage an issue's status stands for on the board; none for one new to Visor or off it. */
export const boardStage = (board: JiraBoard, issue: { status: string; statusId?: string }) =>
  boardLanes(board).find((lane) => onLane(board, lane, issue))?.stage;

const OR = new Intl.ListFormat('en', { type: 'disjunction' });

/** Names in a list ending with "or", like `In QA or QA Passed`. */
export const orList = (names: string[]) => OR.format(names);

/** The board's projects, like `PROJ` or `TEST, GEL or CORE`. */
export const boardProjects = ({ projectKeys }: JiraBoard) => orList(projectKeys);

/** The board's lanes that stand for `stage`, in board order. */
export const boardStatuses = (board: JiraBoard, stage: JiraStage) =>
  boardLanes(board).flatMap((lane) => (lane.stage === stage ? [lane.name] : []));

const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

// The statuses for JQL: ids on a board from Jira, which a rename leaves alone, else quoted names.
const statusTerms = (board: JiraBoard, lanes: JiraLane[]) =>
  byId(board) ? lanes.map(({ id }) => id).join(', ') : quoted(lanes.map(({ name }) => name));

/** JQL for the board's projects. */
export const jiraProjectJql = ({ projectKeys }: JiraBoard) =>
  projectKeys.length === 1
    ? `project = ${projectKeys[0]}`
    : `project IN (${projectKeys.join(', ')})`;

const boardStatusJql = (board: JiraBoard) =>
  `${jiraProjectJql(board)} AND status IN (${statusTerms(board, boardLanes(board))})`;

// Like the execution board's own filter: epics and sub-tasks aren't cards. Sub-tasks are read apart.
export const jiraBoardJql = (board: JiraBoard) =>
  `${boardStatusJql(board)} AND issuetype != Epic AND issuetype NOT IN subTaskIssueTypes() ORDER BY rank`;

/** The board's sub-tasks, in their own rank order, which show as cards once they leave their parent. */
export const jiraBoardSubtasksJql = (board: JiraBoard) =>
  `${boardStatusJql(board)} AND issuetype IN subTaskIssueTypes() ORDER BY rank`;

type BoardPlace = { status: string; statusId?: string };

// The column an issue's status puts it in, if the board shows it.
const columnOf = (board: JiraBoard, lanes: JiraLane[], issue: BoardPlace) =>
  lanes.find((lane) => onLane(board, lane, issue))?.column;

/**
 * The sub-tasks that are cards of their own: one in another column from its parent, or whose parent
 * isn't on the board, like an epic or one in a status the board leaves out. One in its parent's
 * column, in any of that column's statuses, counts on the parent's card instead.
 */
export const subtaskCards = <Subtask extends BoardPlace & { parent?: { key: string } }>(
  board: JiraBoard,
  issues: (BoardPlace & { key: string })[],
  subtasks: Subtask[],
) => {
  const lanes = boardLanes(board);
  const parents = new Map(issues.map((issue) => [issue.key, columnOf(board, lanes, issue)]));

  return subtasks.filter((subtask) => {
    const parent = subtask.parent && parents.get(subtask.parent.key);

    return parent === undefined || parent !== columnOf(board, lanes, subtask);
  });
};

/** The owner's tickets that are ready to build, which Jira intake starts; none without a building lane. */
export const jiraInProgressJql = (board: JiraBoard) => {
  const building = boardLanes(board).filter((lane) => lane.stage === 'building');

  if (!building.length) return undefined;

  const terms = statusTerms(board, building);
  const status = building.length === 1 ? `status = ${terms}` : `status IN (${terms})`;

  return `${jiraProjectJql(board)} AND assignee = currentUser() AND ${status}`;
};

/** Every project key Visor links tickets from: the default board's and those of boards opened. */
export const linkedProjectKeys = (boards: JiraBoard[]) => [
  ...new Set(boards.flatMap(({ projectKeys }) => projectKeys)),
];

/**
 * The ticket keys a branch or title holds from the projects, in order. Keys are uppercase, except a
 * branch may start with one in any case, after an optional `prefix/`, like `gel-77-offline-cart`.
 * So `fix-flaky-test-3` names no ticket.
 */
export const ticketKeys = (
  projectKeys: readonly string[],
  text: string,
  where: 'branch' | 'title',
) => {
  if (!projectKeys.length) return [];

  const keys = projectKeys.join('|');
  const leading = new RegExp(`^(?:[^/\\s]+/)?((?:${keys})-\\d+)(?![\\w])`, 'i');
  const anywhere = new RegExp(`\\b(?:${keys})-\\d+\\b`, 'g');
  const first = where === 'branch' ? leading.exec(text)?.[1]?.toUpperCase() : undefined;

  return [
    ...new Set([...(first ? [first] : []), ...[...text.matchAll(anywhere)].map(([key]) => key)]),
  ];
};

export const JiraPersonSchema = z.object({
  accountId: z.string(),
  name: z.string(),
  /** An https avatar URL; the browser loads it through the app's avatar route. */
  avatar: z.optional(z.string()),
});

export type JiraPerson = z.infer<typeof JiraPersonSchema>;

/** Jira's own grouping of a status: to do, in progress or done. */
export const JiraStatusCategorySchema = z.enum(['new', 'indeterminate', 'done']);

export type JiraStatusCategory = z.infer<typeof JiraStatusCategorySchema>;

const ISSUE_FIELDS = {
  key: z.string(),
  summary: z.string(),
  status: z.string(),
  /** Jira's id for the status, which a rename leaves alone. */
  statusId: z.optional(z.string()),
  statusCategory: z.optional(JiraStatusCategorySchema),
  type: z.string(),
  priority: z.string(),
  assignee: z.optional(JiraPersonSchema),
  updated: z.string(),
  url: z.optional(z.string()),
  /** Assigned to the owner. */
  mine: z.optional(z.boolean()),
  /** The issue a sub-task belongs to; other issues have none. */
  parent: z.optional(
    z.object({
      key: z.string(),
      summary: z.string(),
      status: z.optional(z.string()),
      type: z.optional(z.string()),
    }),
  ),
  /** How many sub-tasks the issue has, and how many of them Jira counts as done. */
  subtaskCount: z.optional(z.object({ done: z.number(), total: z.number() })),
};

export const JiraIssueSchema = z.object(ISSUE_FIELDS);

export type JiraIssue = z.infer<typeof JiraIssueSchema>;

/** Jira's API has no reply threads, so a reply is a comment that quotes and mentions. */
export const JiraCommentSchema = z.object({
  id: z.string(),
  author: z.optional(JiraPersonSchema),
  body: z.string(),
  created: z.string(),
});

export type JiraComment = z.infer<typeof JiraCommentSchema>;

export const JiraIssueDetailSchema = z.object({
  ...ISSUE_FIELDS,
  /** The owner's account, for Assign to me. */
  viewer: z.string(),
  /** Markdown converted from the issue's Atlassian document, with mentions as `mentionMarkdown`. */
  description: z.string(),
  /** Whether Jira lets the owner edit the description. */
  descriptionEditable: z.boolean(),
  /** Why Visor can't edit it as Markdown without losing something, like its images. */
  descriptionLocked: z.optional(z.string()),
  reporter: z.optional(JiraPersonSchema),
  /** When it was filed, when Jira was asked for it. */
  created: z.optional(z.string()),
  labels: z.array(z.string()),
  subtasks: z.array(
    z.object({
      key: z.string(),
      summary: z.string(),
      status: z.string(),
      statusCategory: z.optional(JiraStatusCategorySchema),
      type: z.optional(z.string()),
    }),
  ),
  comments: z.array(JiraCommentSchema),
});

export type JiraIssueDetail = z.infer<typeof JiraIssueDetailSchema>;

/** A status the issue can move to, through its workflow transition. */
export const JiraTransitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  /** Jira's category for the status it moves to, so one off the board still gets its color. */
  statusCategory: z.optional(JiraStatusCategorySchema),
});

export type JiraTransition = z.infer<typeof JiraTransitionSchema>;

const commentError = 'Write up to 32000 characters.';

export const JiraCommentInputSchema = z.object({
  body: z
    .string({ error: commentError })
    .check(
      z.maxLength(32_000, { error: commentError }),
      z.trim(),
      z.minLength(1, { error: commentError }),
    ),
});

const descriptionError = 'Write up to 32000 characters.';

/** The new description, and the one the editor started from, so a change since isn't overwritten. */
export const JiraDescriptionInputSchema = z.object({
  body: z
    .string({ error: descriptionError })
    .check(z.maxLength(32_000, { error: descriptionError }), z.trim()),
  base: z
    .string({ error: 'Say which description this edits.' })
    .check(z.maxLength(500_000, { error: 'Say which description this edits.' })),
});

export type JiraDescriptionInput = z.infer<typeof JiraDescriptionInputSchema>;

export const JiraTransitionInputSchema = z.object({
  id: z
    .string({ error: 'Pick a status.' })
    .check(z.regex(/^\d{1,20}$/, { error: 'Pick a status.' })),
});

/** Assigns an issue to someone, or to no one with `null`. */
export const JiraAssigneeInputSchema = z.object({
  accountId: z.nullable(
    z
      .string({ error: 'Pick someone to assign.' })
      .check(z.regex(/^[\w:-]{1,128}$/, { error: 'Pick someone to assign.' })),
  ),
});

export const JIRA_KEY = /^[A-Z][A-Z0-9]*-\d+$/;

/** The Jira project a ticket's key is in: `TEST` for `TEST-1234`. A project key holds no hyphen. */
export const ticketProjectKey = (key: string) => key.split('-', 1)[0] ?? key;

/** How the comment editor writes a mention; the server turns it into a Jira mention. */
export const mentionMarkdown = (person: Pick<JiraPerson, 'accountId' | 'name'>) =>
  `[@${person.name}](mention:${person.accountId})`;

export const JIRA_KEY_PREFIX = new RegExp(JIRA_KEY.source.slice(0, -1) + '(?=-|$)');

export const JIRA_BROWSE_PATH = new RegExp('/browse/(' + JIRA_KEY.source.slice(1, -1) + ')$');
