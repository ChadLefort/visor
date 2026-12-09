import { expect, test } from 'bun:test';

import backlogs from './jira-backlog.fixtures.json';
import {
  boardBacklog,
  boardWarnings,
  jiraLinkSuggestionsJql,
  reconcileBoard,
  savedBoard,
  statusStage,
} from './jira-boards';
import type { JiraBoardRead } from './jira-boards';
import { boardStatusNames, DEFAULT_JIRA_BOARD, JiraBoardSchema } from './jira-panel';
import type { JiraBoard, JiraMapping, JiraStatusCategory } from './jira-panel';

const read: JiraBoardRead = {
  id: 1,
  name: 'TEST Sprint board',
  projectKeys: ['TEST'],
  columns: [
    { name: 'To Do', statuses: [{ id: '10000', name: 'To Do', category: 'new' }] },
    {
      name: 'In Progress',
      statuses: [
        { id: '3', name: 'In Progress', category: 'indeterminate' },
        { id: '10030', name: 'Blocked', category: 'indeterminate' },
      ],
    },
    {
      name: 'Code Review',
      statuses: [{ id: '10002', name: 'Code Review', category: 'indeterminate' }],
    },
    { name: 'QA', statuses: [{ id: '10040', name: 'Acceptance', category: 'indeterminate' }] },
    { name: 'Done', statuses: [{ id: '10006', name: 'Done', category: 'done' }] },
  ],
};

test('guesses a stage from the common names first, then from the Jira category', () => {
  const guess = (name: string, category?: JiraStatusCategory) => {
    const status = { id: '1', name, ...(category ? { category } : {}) };

    const { board, unsure } = reconcileBoard({
      id: 3,
      name: 'TEST Kanban board',
      projectKeys: ['TEST'],
      columns: [{ name, statuses: [status] }],
    });

    return { stage: board.stages[status.id], sure: unsure.length === 0 };
  };

  expect(guess(' Code review ')).toEqual({ stage: 'review', sure: true });
  expect(guess('QA Passed', 'indeterminate')).toEqual({ stage: 'approved', sure: true });
  expect(guess('Acceptance', 'indeterminate')).toEqual({ stage: 'building', sure: false });
  expect(guess('Shelved', 'done')).toEqual({ stage: 'done', sure: false });
  expect(guess('Mystery')).toEqual({ stage: 'new', sure: false });
});

test('a board Visor has not seen gets a guess for every status, flagging the unsure ones', () => {
  const { board, unsure } = reconcileBoard(read);

  expect(board).toMatchObject({ id: 1, name: 'TEST Sprint board', projectKeys: ['TEST'] });
  expect(board.stages).toEqual({
    10_000: 'new',
    3: 'building',
    10_030: 'building',
    10_002: 'review',
    10_040: 'review',
    10_006: 'done',
  });
  expect(unsure).toEqual(['10040']);
  expect(board.columns[0]).toEqual({ name: 'To Do', statuses: [{ id: '10000', name: 'To Do' }] });
});

test('a guess from the category never comes before the stage of a status to its left', () => {
  const sprint: JiraBoardRead = {
    id: 2,
    name: 'TEST Sprint board',
    projectKeys: ['TEST'],
    columns: [
      {
        name: 'In Progress',
        statuses: [{ id: '1', name: 'In Progress', category: 'indeterminate' }],
      },
      {
        name: 'In Review',
        statuses: [
          { id: '2', name: 'In Review', category: 'indeterminate' },
          { id: '3', name: 'Ready to Test', category: 'indeterminate' },
        ],
      },
      { name: 'In QA', statuses: [{ id: '4', name: 'In QA', category: 'indeterminate' }] },
      {
        name: 'Done',
        statuses: [
          { id: '5', name: "Won't Do", category: 'done' },
          { id: '6', name: 'Shipped', category: 'done' },
          { id: '7', name: 'Reopened', category: 'indeterminate' },
        ],
      },
    ],
  };

  const { board, unsure } = reconcileBoard(sprint);

  expect(board.stages).toEqual({
    1: 'building',
    2: 'review',
    3: 'review',
    4: 'testing',
    5: 'stopped',
    6: 'done',
    7: 'stopped',
  });
  expect(unsure).toEqual(['3', '6', '7']);
});

test('the mapping is kept by status id when columns are renamed or statuses move', () => {
  const { board: saved } = reconcileBoard(read);
  const mapped = { ...saved, stages: { ...saved.stages, 10_040: 'testing' as const } };

  const moved: JiraBoardRead = {
    ...read,
    columns: [
      { name: 'Backlog', statuses: [{ id: '10000', name: 'To Do' }] },
      {
        name: 'Doing',
        statuses: [
          { id: '3', name: 'In Progress' },
          { id: '10040', name: 'Acceptance' },
        ],
      },
      { name: 'Code Review', statuses: [{ id: '10002', name: 'Peer review' }] },
      {
        name: 'Blocked',
        statuses: [
          { id: '10030', name: 'Blocked' },
          { id: '10006', name: 'Done' },
        ],
      },
    ],
  };

  const { board, unsure } = reconcileBoard(moved, mapped);

  expect(unsure).toEqual([]);
  expect(board.stages).toEqual(mapped.stages);
  expect(board.columns.map(({ name }) => name)).toEqual([
    'Backlog',
    'Doing',
    'Code Review',
    'Blocked',
  ]);
});

test('a new column stays unmapped and is flagged, and a removed one flags its stage', () => {
  const { board: saved } = reconcileBoard(read);
  const mapped = { ...saved, stages: { ...saved.stages, 10_040: 'testing' as const } };

  const changed: JiraBoardRead = {
    ...read,
    columns: [
      ...read.columns.filter(({ name }) => name !== 'QA'),
      { name: 'Design Review', statuses: [{ id: '10050', name: 'Design Review' }] },
    ],
  };

  const { board } = reconcileBoard(changed, mapped);

  expect(board.stages['10050']).toBeUndefined();
  expect(boardWarnings(board)).toEqual([
    { kind: 'unmapped', column: 'Design Review', statuses: ['Design Review'] },
    { kind: 'uncovered', stage: 'testing', removed: true },
  ]);

  const fixed = { ...board, stages: { ...board.stages, 10_050: 'testing' as const } };
  const ignored = { ...fixed, stages: { ...fixed.stages, 3: 'ignore', 10_030: 'ignore' } as const };

  expect(boardWarnings(fixed)).toEqual([]);
  expect(boardWarnings(ignored)).toEqual([
    { kind: 'uncovered', stage: 'building', removed: false },
  ]);
});

test('a saved board is found by id among the default and opened boards', () => {
  const opened = { ...DEFAULT_JIRA_BOARD, id: 3, name: 'Gel Kanban' };
  const settings = { jiraBoard: { ...DEFAULT_JIRA_BOARD, id: 1 }, jiraBoards: [opened] };

  expect(savedBoard(settings, 3)).toBe(opened);
  expect(savedBoard(settings, 1)?.id).toBe(1);
  expect(savedBoard(settings, 9)).toBeUndefined();
  expect(savedBoard(settings, null)).toBeUndefined();
});

const waiting: JiraBoardRead = {
  ...read,
  columns: [
    {
      name: 'Ideas',
      statuses: [
        { id: '10050', name: 'Solutioning', category: 'new' },
        { id: '10051', name: 'Ready', category: 'new' },
      ],
    },
    ...read.columns,
  ],
};

const opened = (board: JiraBoardRead) => reconcileBoard(board).board;

const mapColumn = (board: JiraBoard, column: string, place: JiraMapping): JiraBoard => {
  const ids = board.columns.find(({ name }) => name === column)?.statuses.map(({ id }) => id) ?? [];

  return {
    ...board,
    stages: { ...board.stages, ...Object.fromEntries(ids.map((id) => [id, place])) },
  };
};

test('a backlog Jira names is kept on the board and wins over the guesses', () => {
  const board = opened({ ...waiting, backlog: 'To Do' });

  expect(board.backlog).toBe('To Do');
  expect(boardBacklog(board)).toBe('To Do');
  expect(reconcileBoard(waiting, board).board.backlog).toBeUndefined();
  expect(boardBacklog(mapColumn(board, 'To Do', 'ignore'))).toBeUndefined();
});

// The iPhone app reads the same cases to hide the same column.
test.each(backlogs)('the backlog column: $name', ({ board, backlog }) => {
  expect(boardBacklog(JiraBoardSchema.parse(board))).toBe(backlog ?? undefined);
});

test('a read that couldn’t learn the backlog keeps the one saved, and a new board has none', () => {
  const saved = opened({ ...waiting, backlog: 'Ideas' });

  expect(reconcileBoard({ ...waiting, backlogUnread: true }, saved).board.backlog).toBe('Ideas');
  expect(reconcileBoard({ ...waiting, backlogUnread: true }).board.backlog).toBeUndefined();
});

test('without Jira’s word, a first column of To do statuses before another To do is the backlog', () => {
  const board = opened(waiting);

  expect(boardBacklog(board)).toBe('Ideas');
  expect(boardBacklog(mapColumn(board, 'To Do', 'building'))).toBeUndefined();
  expect(boardBacklog(mapColumn(board, 'Ideas', 'building'))).toBeUndefined();
});

test('a first column named Backlog, in any case, is the backlog', () => {
  const named = opened({
    ...read,
    columns: [
      { name: 'BACKLOG', statuses: [{ id: '3', name: 'In Progress' }] },
      ...read.columns.slice(1),
    ],
  });

  expect(boardBacklog(named)).toBe('BACKLOG');
  expect(boardBacklog(mapColumn(named, 'BACKLOG', 'ignore'))).toBeUndefined();
});

test('a board with neither has no backlog, nor one whose backlog is all it shows', () => {
  expect(boardBacklog(opened(read))).toBeUndefined();
  expect(boardBacklog(DEFAULT_JIRA_BOARD)).toBeUndefined();

  const alone = opened({
    ...read,
    backlog: 'Backlog',
    columns: [{ name: 'Backlog', statuses: [{ id: '10000', name: 'To Do', category: 'new' }] }],
  });

  expect(boardBacklog(alone)).toBeUndefined();
});

test('link suggestions are your working cards, then the backlog, then your finished cards', () => {
  const cards = 'AND issuetype != Epic AND issuetype NOT IN subTaskIssueTypes()';

  const board: JiraBoard = {
    id: 9,
    name: 'Execution',
    projectKeys: ['TEST'],
    columns: [
      { name: 'Backlog', statuses: [{ id: '1', name: 'Backlog' }] },
      { name: 'On Deck', statuses: [{ id: '2', name: 'On Deck' }] },
      { name: 'Developing', statuses: [{ id: '3', name: 'Developing' }] },
      { name: 'Deploy', statuses: [{ id: '4', name: 'Ready to Deploy' }] },
      { name: 'Done', statuses: [{ id: '5', name: 'Done' }] },
    ],
    stages: { 1: 'new', 2: 'new', 3: 'building', 4: 'merged', 5: 'done' },
  };

  expect(jiraLinkSuggestionsJql(board)).toEqual([
    `project = TEST AND status IN (2, 3) ${cards} AND assignee = currentUser() ORDER BY rank`,
    `project = TEST AND status IN (1) ${cards} ORDER BY rank`,
    `project = TEST AND status IN (4, 5) ${cards} AND assignee = currentUser() ORDER BY rank`,
  ]);

  expect(jiraLinkSuggestionsJql(DEFAULT_JIRA_BOARD)).toEqual([
    `project = PROJ AND status IN ("To Do", "In Progress", "In Review") ${cards} AND assignee = currentUser() ORDER BY rank`,
    `project = PROJ AND status IN ("Done") ${cards} AND assignee = currentUser() ORDER BY rank`,
  ]);
});

const defaultStage = (status: string, category?: JiraStatusCategory) =>
  statusStage(status, DEFAULT_JIRA_BOARD, category);

test('each board lane is its own stage, in board order', () => {
  expect(boardStatusNames(DEFAULT_JIRA_BOARD).map((status) => defaultStage(status))).toEqual([
    'new',
    'building',
    'review',
    'done',
  ]);
});

test('other workflows’ names for the same steps match their lane, whatever the case', () => {
  expect(defaultStage('Backlog')).toBe('new');
  expect(defaultStage('In Development', 'indeterminate')).toBe('building');
  expect(defaultStage('Code Review', 'indeterminate')).toBe('review');
  expect(defaultStage(' qa passed ')).toBe('approved');
  expect(defaultStage('Closed', 'done')).toBe('done');
  expect(defaultStage("Won't Do", 'done')).toBe('stopped');
});

test('a status off the board follows Jira’s category', () => {
  expect(defaultStage('Waiting for Info', 'indeterminate')).toBe('building');
  expect(defaultStage('Parked', 'done')).toBe('done');
  expect(defaultStage('Triage', 'new')).toBe('new');
  expect(defaultStage('Mystery')).toBe('new');
});

test("a configured board's lanes take its stages ahead of the common names", () => {
  const board: JiraBoard = {
    name: 'TEST Bug triage',
    projectKeys: ['TEST'],
    columns: [
      { name: 'Verify', statuses: [{ id: '10', name: 'Ready for QA' }] },
      { name: 'Fixing', statuses: [{ id: '3', name: 'In Progress' }] },
      {
        name: 'Shipped',
        statuses: [
          { id: '11', name: 'Shipped' },
          { id: '12', name: 'Parked' },
        ],
      },
    ],
    stages: { 10: 'testing', 3: 'building', 11: 'merged', 12: 'ignore' },
  };

  expect(statusStage('ready for qa', board)).toBe('testing');
  expect(statusStage('Shipped', board, 'done')).toBe('merged');
  expect(statusStage('Parked', board, 'done')).toBe('done');
  expect(statusStage('Mystery', board)).toBe('new');
  expect(statusStage('In Review', board)).toBe('review');
});
