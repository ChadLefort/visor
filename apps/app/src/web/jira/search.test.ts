import { expect, test } from 'bun:test';

import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router';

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

test('one status reads plainly in a link, several as a list, and both come back', () => {
  const one = defaultStringifySearch({ status: 'QA Passed', people: 'owner' });
  const several = defaultStringifySearch({ status: ['In Progress', 'In Review'] });

  expect(jiraSearch(defaultParseSearch(one))).toEqual({ status: 'QA Passed', people: 'owner' });
  expect(jiraSearch(defaultParseSearch(several))).toEqual({
    status: ['In Progress', 'In Review'],
  });
  // Older links wrote even one person as a list, and still open.
  expect(jiraSearch(defaultParseSearch('?people=%5B%22owner%22%5D'))).toEqual({ people: 'owner' });
});
