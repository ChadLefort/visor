import { expect, test } from 'bun:test';

import { agentLinksTicket, ownerLinksTickets } from './linked-tickets';

const ONE = { key: 'PROJ-1' };
const TWO = { key: 'PROJ-2' };

test('a ticket the agent links stays its own until the owner links or unlinks it', () => {
  const item: Parameters<typeof agentLinksTicket>[0] = { linkedTicket: ONE };

  agentLinksTicket(item, ONE);
  expect(item.selfLinked).toBeUndefined();

  agentLinksTicket(item, TWO);
  agentLinksTicket(item, { ...TWO, summary: 'Blank page' });
  expect(item.selfLinked).toEqual(['PROJ-2']);

  const unlinked = structuredClone(item);

  ownerLinksTickets(unlinked, { unlinkTicket: 'PROJ-2' });
  expect(unlinked).toEqual({ linkedTicket: ONE });

  ownerLinksTickets(item, { linkedTicket: TWO });
  expect(item.selfLinked).toBeUndefined();
});
