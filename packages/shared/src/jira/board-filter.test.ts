import { expect, test } from 'bun:test';

import { boardHolds, boardPeople, boardTypes } from './board-filter';
import fixtures from './board-filter.fixtures.json';
import { JiraIssueSchema } from './jira-panel';

const issues = fixtures.issues.map((issue) => JiraIssueSchema.parse(issue));

for (const { name, filter, shown, types } of fixtures.cases) {
  test(name, () => {
    expect(issues.filter((issue) => boardHolds(issue, filter)).map(({ key }) => key)).toEqual(
      shown,
    );
    expect(boardTypes(issues, filter)).toEqual(types);
  });
}

test('lists each person once, Unassigned first and the rest by name', () => {
  expect(boardPeople(issues).map(({ id }) => id)).toEqual(fixtures.people);
});
