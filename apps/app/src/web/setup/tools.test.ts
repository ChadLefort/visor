import { expect, test } from 'bun:test';

import { ghReady, neededTools } from './tools';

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

test('gh is ready only once it is installed and signed in', () => {
  expect(ghReady([{ tool: 'git', installed: true }])).toBe(false);
  expect(ghReady([{ tool: 'gh', installed: false }])).toBe(false);
  expect(ghReady([{ tool: 'gh', installed: true, signedIn: false }])).toBe(false);
  expect(ghReady([{ tool: 'gh', installed: true, signedIn: true }])).toBe(true);
});
