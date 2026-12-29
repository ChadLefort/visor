import { expect, test } from 'bun:test';

import { canForkToPi } from './pi-handoff';
import { cases } from './pi-handoff.fixtures.json';
import type { Ticket } from './ticket';

test('only work on this computer, in a repository, can be copied into Pi', () => {
  for (const { forks, ...ticket } of cases) {
    expect(canForkToPi(ticket as Pick<Ticket, 'kind' | 'repository' | 'workspace'>)).toBe(forks);
  }
});
