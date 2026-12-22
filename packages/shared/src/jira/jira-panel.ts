import * as z from 'zod/mini';

export const JIRA_WORK_STAGES = ['new', 'building', 'review', 'testing', 'approved'] as const;

export const JIRA_END_STAGES = ['merged', 'done', 'stopped'] as const;

export const JIRA_STAGES = [...JIRA_WORK_STAGES, ...JIRA_END_STAGES] as const;

export type JiraStage = (typeof JIRA_STAGES)[number];

export const JiraProjectKeySchema = z.string().check(z.regex(/^[A-Z][A-Z0-9]{0,9}$/));

// Quoted into JQL, so no quotes, backslashes or control characters.
export const JiraStatusNameSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(60), z.regex(/^[^"\\\p{Cc}]+$/u));

const JiraNameSchema = z.string().check(z.minLength(1), z.maxLength(100), z.regex(/^[^\p{Cc}]+$/u));

export const JiraStatusIdSchema = z.string().check(z.regex(/^\d{1,20}$/));

export const JiraBoardIdSchema = z.int().check(z.positive(), z.lte(2 ** 53 - 1));

export const JIRA_MAPPINGS = [...JIRA_STAGES, 'ignore'] as const;

export type JiraMapping = (typeof JIRA_MAPPINGS)[number];

export const JiraBoardStatusSchema = z.object({
  id: JiraStatusIdSchema,
  name: JiraStatusNameSchema,
});

export const JiraColumnSchema = z.object({
  name: JiraNameSchema,
  statuses: z.array(JiraBoardStatusSchema).check(z.maxLength(30)),
});

export const JiraBoardSchema = z
  .object({
    /** Jira's id for the board; the built-in board isn't read from Jira and has none. */
    id: z.optional(JiraBoardIdSchema),
    name: JiraNameSchema,
    projectKeys: z.array(JiraProjectKeySchema).check(z.minLength(1), z.maxLength(20)),
    columns: z.array(JiraColumnSchema).check(z.minLength(1), z.maxLength(30)),
    stages: z.record(JiraStatusIdSchema, z.enum(JIRA_MAPPINGS)),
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

export type JiraLane = { id: string; name: string; column: string; stage?: JiraStage };

export const boardLanes = ({ columns, stages }: JiraBoard): JiraLane[] =>
  columns.flatMap((column) =>
    column.statuses.flatMap((item) => {
      const stage = stages[item.id];

      if (stage === 'ignore') return [];

      return [{ ...item, column: column.name, ...(stage ? { stage } : {}) }];
    }),
  );

export const boardColumns = (board: JiraBoard) => {
  const lanes = boardLanes(board);

  return board.columns.flatMap(({ name }) => {
    const held = lanes.filter((lane) => lane.column === name);

    return held.length ? [{ name, lanes: held }] : [];
  });
};

export const boardStatusNames = (board: JiraBoard) => boardLanes(board).map(({ name }) => name);

// A board read from Jira matches a status by its id, so one renamed in Jira still matches. The
// built-in board's ids are placeholders, so it matches by name.
const byId = (board: JiraBoard) => board.id !== undefined;

export const onLane = (
  board: JiraBoard,
  lane: Pick<JiraLane, 'id' | 'name'>,
  { status, statusId }: { status: string; statusId?: string },
) => (byId(board) && statusId ? statusId === lane.id : status === lane.name);

export const boardStage = (board: JiraBoard, issue: { status: string; statusId?: string }) =>
  boardLanes(board).find((lane) => onLane(board, lane, issue))?.stage;

const OR = new Intl.ListFormat('en', { type: 'disjunction' });

export const orList = (names: string[]) => OR.format(names);

export const boardProjects = ({ projectKeys }: JiraBoard) => orList(projectKeys);

export const boardStatuses = (board: JiraBoard, stage: JiraStage) =>
  boardLanes(board).flatMap((lane) => (lane.stage === stage ? [lane.name] : []));

export const ASSIGNED_EMPTY = {
  some: 'No unstarted tickets assigned to you in {building}. Move one there in Jira, then refresh.',
  none: 'No Jira status maps to Building, so no ticket can start. Map one in Settings, Jira.',
} as const;

export const assignedEmptyText = (board: JiraBoard) => {
  const building = boardStatuses(board, 'building');

  return building.length
    ? ASSIGNED_EMPTY.some.replace('{building}', () => orList(building))
    : ASSIGNED_EMPTY.none;
};

const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

const statusTerms = (board: JiraBoard, lanes: JiraLane[]) =>
  byId(board) ? lanes.map(({ id }) => id).join(', ') : quoted(lanes.map(({ name }) => name));

export const jiraProjectJql = ({ projectKeys }: JiraBoard) =>
  projectKeys.length === 1
    ? `project = ${projectKeys[0]}`
    : `project IN (${projectKeys.join(', ')})`;

const statusJql = (board: JiraBoard, lanes: JiraLane[]) =>
  `${jiraProjectJql(board)} AND status IN (${statusTerms(board, lanes)})`;

// Like the execution board's own filter: epics and sub-tasks aren't cards. Sub-tasks are read apart.
export const jiraCardsJql = (board: JiraBoard, lanes: JiraLane[]) =>
  `${statusJql(board, lanes)} AND issuetype != Epic AND issuetype NOT IN subTaskIssueTypes()`;

export const jiraBoardFilterJql = (board: JiraBoard) => jiraCardsJql(board, boardLanes(board));

export const jiraBoardJql = (board: JiraBoard) => `${jiraBoardFilterJql(board)} ORDER BY rank`;

export const jiraBoardSubtasksJql = (board: JiraBoard) =>
  `${statusJql(board, boardLanes(board))} AND issuetype IN subTaskIssueTypes() ORDER BY rank`;

type BoardPlace = { status: string; statusId?: string };

const columnOf = (board: JiraBoard, lanes: JiraLane[], issue: BoardPlace) =>
  lanes.find((lane) => onLane(board, lane, issue))?.column;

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

export const jiraInProgressJql = (board: JiraBoard) => {
  const building = boardLanes(board).filter((lane) => lane.stage === 'building');

  if (!building.length) return undefined;

  const terms = statusTerms(board, building);
  const status = building.length === 1 ? `status = ${terms}` : `status IN (${terms})`;

  return `${jiraProjectJql(board)} AND assignee = currentUser() AND ${status}`;
};

export const linkedProjectKeys = (boards: JiraBoard[]) => [
  ...new Set(boards.flatMap(({ projectKeys }) => projectKeys)),
];

const ticketKeyPatterns = new Map<string, { leading: RegExp; anywhere: RegExp }>();

const patternsFor = (keys: string) => {
  const cached = ticketKeyPatterns.get(keys);

  if (cached) return cached;

  const built = {
    leading: new RegExp(`^(?:[^/\\s]+/)?((?:${keys})-\\d+)(?![\\w])`, 'i'),
    anywhere: new RegExp(`\\b(?:${keys})-\\d+\\b`, 'g'),
  };

  if (ticketKeyPatterns.size >= 64) ticketKeyPatterns.clear();

  ticketKeyPatterns.set(keys, built);

  return built;
};

export const ticketKeys = (
  projectKeys: readonly string[],
  text: string,
  where: 'branch' | 'title',
) => {
  if (!projectKeys.length) return [];

  const { leading, anywhere } = patternsFor(projectKeys.join('|'));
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

export const JiraStatusCategorySchema = z.enum(['new', 'indeterminate', 'done']);

export type JiraStatusCategory = z.infer<typeof JiraStatusCategorySchema>;

const ISSUE_FIELDS = {
  key: z.string(),
  summary: z.string(),
  status: z.string(),
  statusId: z.optional(z.string()),
  statusCategory: z.optional(JiraStatusCategorySchema),
  type: z.string(),
  priority: z.string(),
  assignee: z.optional(JiraPersonSchema),
  updated: z.string(),
  url: z.optional(z.string()),
  mine: z.optional(z.boolean()),
  parent: z.optional(
    z.object({
      key: z.string(),
      summary: z.string(),
      status: z.optional(z.string()),
      type: z.optional(z.string()),
    }),
  ),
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
  viewer: z.string(),
  started: z.optional(z.boolean()),
  description: z.string(),
  descriptionEditable: z.boolean(),
  /** Why Visor can't edit it as Markdown without losing something, like its images. */
  descriptionLocked: z.optional(z.string()),
  reporter: z.optional(JiraPersonSchema),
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

export const JiraTransitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  statusCategory: z.optional(JiraStatusCategorySchema),
});

export type JiraTransition = z.infer<typeof JiraTransitionSchema>;

export const MAX_JIRA_TEXT = 32_000;

const textError = `Write up to ${MAX_JIRA_TEXT} characters.`;

export const JiraCommentInputSchema = z.object({
  body: z
    .string({ error: textError })
    .check(
      z.maxLength(MAX_JIRA_TEXT, { error: textError }),
      z.trim(),
      z.minLength(1, { error: textError }),
    ),
});

/** The new description, and the one the editor started from, so a change since isn't overwritten. */
export const JiraDescriptionInputSchema = z.object({
  body: z
    .string({ error: textError })
    .check(z.maxLength(MAX_JIRA_TEXT, { error: textError }), z.trim()),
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

export const JiraAssigneeInputSchema = z.object({
  accountId: z.nullable(
    z
      .string({ error: 'Pick someone to assign.' })
      .check(z.regex(/^[\w:-]{1,128}$/, { error: 'Pick someone to assign.' })),
  ),
});

export const JIRA_KEY = /^[A-Z][A-Z0-9]*-\d+$/;

export const ticketProjectKey = (key: string) => key.split('-', 1)[0] ?? key;

export const isBoardTicketKey = (board: Pick<JiraBoard, 'projectKeys'>, key: string) =>
  JIRA_KEY.test(key) && board.projectKeys.includes(ticketProjectKey(key));

export type StartableJiraIssue = {
  key: string;
  status: string;
  statusId?: string;
  assigneeAccountId?: string;
  viewer: string;
  started?: boolean;
};

export const isStartableJiraIssue = (board: JiraBoard, issue: StartableJiraIssue) =>
  !issue.started &&
  Boolean(issue.viewer) &&
  issue.assigneeAccountId === issue.viewer &&
  isBoardTicketKey(board, issue.key) &&
  boardStage(board, issue) === 'building';

/** How the comment editor writes a mention; the server turns it into a Jira mention. */
export const mentionMarkdown = (person: Pick<JiraPerson, 'accountId' | 'name'>) =>
  `[@${person.name}](mention:${person.accountId})`;

export const JIRA_KEY_PREFIX = new RegExp(JIRA_KEY.source.slice(0, -1) + '(?=-|$)');

export const JIRA_BROWSE_PATH = new RegExp('/browse/(' + JIRA_KEY.source.slice(1, -1) + ')$');

export const jiraKeyOf = (url: string) => JIRA_BROWSE_PATH.exec(url)?.[1];
