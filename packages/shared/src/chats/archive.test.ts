import { expect, test } from 'bun:test';

import { removeTakesRuns } from './archive';
import fixtures from './remove-runs.fixtures.json';

test.each(fixtures.cases)('Remove offers to take runs: %p', ({ key, takesRuns }) => {
  const item = fixtures.conversations.find((each) => each.key === key);

  expect(item && removeTakesRuns(item, fixtures.conversations)).toBe(takesRuns);
});
