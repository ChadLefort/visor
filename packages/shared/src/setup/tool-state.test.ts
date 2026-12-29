import { expect, test } from 'bun:test';

import { neededTools } from './tool-state';

test('gh is optional, so only the rest count toward ready', () => {
  expect(
    neededTools([
      { tool: 'git', installed: true },
      { tool: 'gh', installed: true, signedIn: false },
      { tool: 'visor', installed: false },
    ]),
  ).toEqual({ total: 2, ready: 1 });
});
