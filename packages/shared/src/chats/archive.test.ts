import { expect, test } from 'bun:test';

import { matchesConversation, removeTakesRuns } from './archive';
import search from './conversation-search.fixtures.json';
import fixtures from './remove-runs.fixtures.json';

test.each(fixtures.cases)('Remove offers to take runs: %p', ({ key, takesRuns }) => {
  const item = fixtures.conversations.find((each) => each.key === key);

  expect(item && removeTakesRuns(item, fixtures.conversations)).toBe(takesRuns);
});

test.each(search.cases)('Search finds conversations by %p', ({ query, keys }) => {
  const names = new Map(search.projects.map((project) => [project.path, project.name]));

  expect(
    search.items
      .filter((item) => matchesConversation(item, query, (path) => names.get(path)))
      .map((item) => item.key),
  ).toEqual(keys);
});
