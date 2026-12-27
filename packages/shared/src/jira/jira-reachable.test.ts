import { expect, test } from 'bun:test';

import { reachableStatuses } from './jira-reachable';
import cases from './jira-reachable.fixtures.json';

for (const { name, statuses, current, transitions, expected } of cases) {
  test(name, () => {
    expect(reachableStatuses(statuses, current, transitions)).toEqual(expected);
  });
}
