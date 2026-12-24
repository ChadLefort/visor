import { expect, test } from 'bun:test';

import { neededTools } from './tool-state';

test('gh and jira are optional, so only the rest count toward ready', () => {
  expect(
    neededTools([
      { tool: 'git', installed: true },
      { tool: 'gh', installed: false },
      { tool: 'jira', installed: true, signedIn: false },
      { tool: 'visor', installed: false },
    ]),
  ).toEqual({ total: 2, ready: 1 });
});
