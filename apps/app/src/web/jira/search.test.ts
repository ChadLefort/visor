import { expect, test } from 'bun:test';

import { JiraSearchSchema } from './search';

const jiraSearch = (search: Record<string, unknown>) => JiraSearchSchema.parse(search);

test('the Jira address keeps known filters and drops anything else', () => {
  expect(
    jiraSearch({
      tab: 'search',
      mine: true,
      q: 'login',
      people: ['5b10ac8d82e05b22cc7d4ef5', '', 'bad id!', 4],
      type: ['Bug', 'Story'],
      search: 'dialog',
      status: 'In Progress',
      other: 'x',
    }),
  ).toEqual({
    tab: 'search',
    q: 'login',
    people: ['5b10ac8d82e05b22cc7d4ef5', ''],
    type: ['Bug', 'Story'],
    search: 'dialog',
    status: 'In Progress',
  });
  expect(jiraSearch({ tab: 'board', mine: 'yes', q: '', people: [], status: [''] })).toEqual({});
});
