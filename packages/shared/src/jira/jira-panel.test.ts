import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { isTicketKey } from '../tasks/local-tasks';
import assignedEmptyCases from './jira-assigned-empty.fixtures.json';
import {
  assignedEmptyText,
  boardColumns,
  boardStage,
  boardStatusNames,
  DEFAULT_JIRA_BOARD,
  isStartableJiraIssue,
  JIRA_BROWSE_PATH,
  JIRA_KEY,
  JIRA_KEY_PREFIX,
  jiraBoardJql,
  JiraBoardSchema,
  jiraBoardSubtasksJql,
  jiraInProgressJql,
  linkedProjectKeys,
  subtaskCards,
} from './jira-panel';
import type { JiraBoard } from './jira-panel';
import { DELIVERY_BOARD } from './jira-panel.fixture';
import startableCases from './jira-startable.fixtures.json';

test('Jira and task keys share the existing uppercase project grammar', () => {
  for (const key of ['PROJ-1', 'A1-002', 'A-0']) {
    expect(JIRA_KEY.test(key)).toBe(true);
    expect(isTicketKey(key)).toBe(true);
  }

  for (const key of ['', 'proj-1', '1A-1', 'A_B-1', 'PROJ-', 'PROJ-1-more']) {
    expect(JIRA_KEY.test(key)).toBe(false);
    expect(isTicketKey(key)).toBe(false);
  }
});

test('branch and browse matches retain their boundaries', () => {
  expect(JIRA_KEY_PREFIX.exec('PROJ-123-topic')?.[0]).toBe('PROJ-123');
  expect(JIRA_KEY_PREFIX.test('PROJ-123topic')).toBe(false);
  expect(JIRA_BROWSE_PATH.exec('https://jira.example/browse/PROJ-123')?.[1]).toBe('PROJ-123');
  expect(JIRA_BROWSE_PATH.test('/browse/PROJ-123/')).toBe(false);
});

test("the default board holds a new Jira project's statuses", () => {
  expect(jiraBoardJql(DEFAULT_JIRA_BOARD)).toBe(
    'project = PROJ AND status IN ("To Do", "In Progress", "In Review", "Done") AND issuetype != Epic AND issuetype NOT IN subTaskIssueTypes() ORDER BY rank',
  );
  expect(jiraBoardSubtasksJql(DEFAULT_JIRA_BOARD)).toBe(
    'project = PROJ AND status IN ("To Do", "In Progress", "In Review", "Done") AND issuetype IN subTaskIssueTypes() ORDER BY rank',
  );
  expect(jiraInProgressJql(DEFAULT_JIRA_BOARD)).toBe(
    'project = PROJ AND assignee = currentUser() AND status = "In Progress"',
  );
  expect(
    boardColumns(DEFAULT_JIRA_BOARD).flatMap(({ lanes }) => lanes.map(({ stage }) => stage)),
  ).toEqual(['new', 'building', 'review', 'done']);
  expect(z.safeParse(JiraBoardSchema, DEFAULT_JIRA_BOARD).success).toBe(true);
});

test('a board keys its mapping by status id, with ignored statuses off the board', () => {
  const board = (fields: Partial<JiraBoard>) =>
    z.safeParse(JiraBoardSchema, { ...DELIVERY_BOARD, ...fields }).success;

  const ignored: JiraBoard = {
    ...DELIVERY_BOARD,
    stages: { ...DELIVERY_BOARD.stages, 6: 'ignore' },
  };

  expect(boardStatusNames(ignored)).not.toContain('Ready to Release');
  expect(boardColumns(ignored).map(({ name }) => name)).not.toContain('Ready to Release');
  expect(boardColumns(DELIVERY_BOARD)[3]?.lanes.map(({ stage }) => stage)).toEqual([
    'testing',
    'approved',
  ]);
  expect(board({ stages: { 1: 'new' } })).toBe(true);
  expect(
    boardStage({ ...DELIVERY_BOARD, stages: { 1: 'new' } }, { status: 'In Progress' }),
  ).toBeUndefined();
  expect(board({ stages: { 1: 'building', name: 'new' } })).toBe(false);
  expect(
    board({
      stages: Object.fromEntries(['1', '2', '3', '4', '5', '6'].map((id) => [id, 'ignore'])),
    }),
  ).toBe(false);
  expect(board({ columns: [{ name: 'Talk', statuses: [{ id: '1', name: 'Say "hi"' }] }] })).toBe(
    false,
  );
  expect(board({ projectKeys: ['proj'] })).toBe(false);
  expect(board({ projectKeys: [] })).toBe(false);
});

test('intake reads every project and building lane of a board', () => {
  const board: JiraBoard = {
    name: 'Platform Ops',
    projectKeys: ['TEST', 'CORE'],
    columns: [
      {
        name: 'Doing',
        statuses: [
          { id: '3', name: 'In Progress' },
          { id: '4', name: 'Blocked' },
        ],
      },
    ],
    stages: { 3: 'building', 4: 'building' },
  };

  expect(jiraInProgressJql(board)).toBe(
    'project IN (TEST, CORE) AND assignee = currentUser() AND status IN ("In Progress", "Blocked")',
  );
});

test('a board without a building lane gives intake nothing to read', () => {
  expect(jiraInProgressJql({ ...DEFAULT_JIRA_BOARD, stages: { 1: 'new' } })).toBeUndefined();
});

test('linked keys come from every saved board, once each', () => {
  const sprint = { ...DEFAULT_JIRA_BOARD, projectKeys: ['TEST', 'GEL'] };

  expect(linkedProjectKeys([sprint, { ...sprint, projectKeys: ['GEL', 'CORE'] }])).toEqual([
    'TEST',
    'GEL',
    'CORE',
  ]);
});

test('a board read from Jira matches statuses by id, so a rename in Jira keeps working', () => {
  const board: JiraBoard = {
    id: 1,
    name: 'TEST Sprint board',
    projectKeys: ['TEST'],
    columns: [
      { name: 'To Do', statuses: [{ id: '10000', name: 'To Do' }] },
      { name: 'In Progress', statuses: [{ id: '3', name: 'In Progress' }] },
      { name: 'Done', statuses: [{ id: '10006', name: 'Done' }] },
    ],
    stages: { 10_000: 'new', 3: 'building', 10_006: 'ignore' },
  };

  expect(jiraBoardJql(board)).toBe(
    'project = TEST AND status IN (10000, 3) AND issuetype != Epic AND issuetype NOT IN subTaskIssueTypes() ORDER BY rank',
  );
  expect(jiraBoardSubtasksJql(board)).toBe(
    'project = TEST AND status IN (10000, 3) AND issuetype IN subTaskIssueTypes() ORDER BY rank',
  );
  expect(jiraInProgressJql(board)).toBe(
    'project = TEST AND assignee = currentUser() AND status = 3',
  );
  expect(boardStage(board, { status: 'Building', statusId: '3' })).toBe('building');
  expect(boardStage(board, { status: 'In Progress', statusId: '99' })).toBeUndefined();
  expect(boardStage(DEFAULT_JIRA_BOARD, { status: 'In Progress', statusId: '3' })).toBe('building');
});

const subtask = (key: string, status: string, parent = 'PROJ-1') => ({
  key,
  status,
  parent: { key: parent, summary: 'Parent' },
});

const cardKeys = (
  issues: { key: string; status: string }[],
  subtasks: { key: string; status: string; parent?: { key: string } }[],
) => subtaskCards(DELIVERY_BOARD, issues, subtasks).map(({ key }) => key);

test('a sub-task is a card of its own once it leaves its parent’s column', () => {
  const parent = { key: 'PROJ-1', status: 'In Review' };

  expect(
    cardKeys(
      [parent],
      [
        subtask('PROJ-2', 'In Review'),
        subtask('PROJ-3', 'In Progress'),
        subtask('PROJ-4', 'Ready to Release'),
      ],
    ),
  ).toEqual(['PROJ-3', 'PROJ-4']);

  expect(
    cardKeys(
      [{ key: 'PROJ-1', status: 'In QA' }],
      [subtask('PROJ-2', 'QA Passed'), subtask('PROJ-3', 'In Review')],
    ),
  ).toEqual(['PROJ-3']);
});

test('a sub-task whose parent isn’t on the board is always a card', () => {
  expect(
    cardKeys([{ key: 'PROJ-1', status: 'In Review' }], [subtask('PROJ-2', 'In Review', 'PROJ-9')]),
  ).toEqual(['PROJ-2']);
  expect(cardKeys([{ key: 'PROJ-1', status: 'Done' }], [subtask('PROJ-2', 'In Review')])).toEqual([
    'PROJ-2',
  ]);
  expect(cardKeys([], [{ key: 'PROJ-2', status: 'To Do' }])).toEqual(['PROJ-2']);
});

test('a moved sub-task or parent is placed again', () => {
  const parent = { key: 'PROJ-1', status: 'In Review' };

  expect(cardKeys([parent], [subtask('PROJ-2', 'In Progress')])).toEqual(['PROJ-2']);
  expect(cardKeys([parent], [subtask('PROJ-2', 'In Review')])).toEqual([]);
  expect(
    cardKeys([{ ...parent, status: 'In Progress' }], [subtask('PROJ-2', 'In Progress')]),
  ).toEqual([]);
});

test('a board from Jira places sub-tasks by status id, so a renamed status still matches', () => {
  const board: JiraBoard = { ...DELIVERY_BOARD, id: 7 };
  const parent = { key: 'PROJ-1', status: 'Reviewing', statusId: '3' };

  expect(
    subtaskCards(
      board,
      [parent],
      [
        { ...subtask('PROJ-2', 'Reviewing'), statusId: '3' },
        { ...subtask('PROJ-3', 'Testing'), statusId: '4' },
      ],
    ).map(({ key }) => key),
  ).toEqual(['PROJ-3']);
});

const StartableCaseSchema = z.object({
  name: z.string(),
  board: JiraBoardSchema,
  issue: z.object({
    key: z.string(),
    status: z.string(),
    statusId: z.optional(z.string()),
    assigneeAccountId: z.optional(z.string()),
    viewer: z.string(),
    started: z.optional(z.boolean()),
  }),
  expected: z.boolean(),
});

test.each(z.array(StartableCaseSchema).parse(startableCases))(
  'startable rule: $name',
  ({ board, issue, expected }) => {
    expect(isStartableJiraIssue(board, issue)).toBe(expected);
  },
);

test.each(
  z
    .array(z.object({ name: z.string(), board: JiraBoardSchema, expected: z.string() }))
    .parse(assignedEmptyCases),
)('assigned empty text: $name', ({ board, expected }) => {
  expect(assignedEmptyText(board)).toBe(expected);
});
