import { expect, test } from 'bun:test';

import { parseJiraIssue, parseJiraIssueDetail } from './jira-issues';

test("an issue's page keeps its reporter, filing date and each subtask's type and category", () => {
  const detail = parseJiraIssueDetail({
    key: 'PROJ-1',
    fields: {
      summary: 'Fix',
      reporter: { accountId: 'doug', displayName: 'Doug' },
      created: '2026-03-16T13:46:40.701-0400',
      labels: ['web', 3],
      subtasks: [
        {
          key: 'PROJ-2',
          fields: {
            summary: 'Test',
            status: { name: 'Done', statusCategory: { key: 'done' } },
            issuetype: { name: 'Sub-task' },
          },
        },
        { fields: { summary: 'No key' } },
      ],
    },
  });

  expect(detail).toMatchObject({
    key: 'PROJ-1',
    reporter: { accountId: 'doug', name: 'Doug' },
    created: '2026-03-16T13:46:40.701-0400',
    labels: ['web'],
    subtasks: [
      { key: 'PROJ-2', summary: 'Test', status: 'Done', statusCategory: 'done', type: 'Sub-task' },
    ],
    comments: [],
  });
  expect(parseJiraIssueDetail({ key: 'nope', fields: {} })).toBeUndefined();
});

const parent = {
  key: 'PROJ-1',
  fields: {
    summary: 'Export results',
    status: { name: 'In Review' },
    issuetype: { name: 'Story' },
  },
};

test('a sub-task names its parent, and only a sub-task does', () => {
  expect(
    parseJiraIssue({
      key: 'PROJ-2',
      fields: { summary: 'Write it', issuetype: { name: 'Sub-task', subtask: true }, parent },
    })?.parent,
  ).toEqual({ key: 'PROJ-1', summary: 'Export results', status: 'In Review', type: 'Story' });

  // Jira names an epic as its stories' parent, which doesn't make a story a sub-task.
  expect(
    parseJiraIssue({
      key: 'PROJ-3',
      fields: { issuetype: { name: 'Story', subtask: false }, parent },
    }),
  ).not.toHaveProperty('parent');
  expect(
    parseJiraIssue({
      key: 'PROJ-4',
      fields: { issuetype: { subtask: true }, parent: { key: 'not a key' } },
    }),
  ).not.toHaveProperty('parent');
});

test('an issue counts its sub-tasks and the ones Jira says are done', () => {
  const child = (key: string, category: string) => ({
    key,
    fields: { status: { name: key, statusCategory: { key: category } } },
  });

  expect(
    parseJiraIssue({
      key: 'PROJ-1',
      fields: {
        subtasks: [
          child('PROJ-2', 'done'),
          child('PROJ-3', 'indeterminate'),
          child('PROJ-4', 'done'),
        ],
      },
    })?.subtaskCount,
  ).toEqual({ done: 2, total: 3 });
  expect(parseJiraIssue({ key: 'PROJ-1', fields: { subtasks: [] } })).not.toHaveProperty(
    'subtaskCount',
  );
});
