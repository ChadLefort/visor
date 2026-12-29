import { expect, test } from 'bun:test';

import { canForkToPi } from './pi-handoff';
import { cases } from './pi-handoff.fixtures.json';

test('only work on this computer, in a repository, can be copied into Pi', () => {
  for (const { forks, ...ticket } of cases) {
    expect(canForkToPi(ticket as Parameters<typeof canForkToPi>[0])).toBe(forks);
  }
});
