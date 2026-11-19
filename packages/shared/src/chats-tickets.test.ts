import { expect, it } from 'bun:test';

import {
  chatTickets,
  ItemLinksSchema,
  MAX_CHAT_LINKS,
  relinkedTickets,
  withoutTicket,
  withTicket,
} from './chats';

const ONE = { key: 'AP-1' };
const TWO = { key: 'AP-2', summary: 'Sub task' };
const THREE = { key: 'AP-3' };

it('makes the first ticket linked the primary and adds the rest beside it, each once', () => {
  const linked = [ONE, TWO, ONE, THREE].reduce(withTicket, {});

  expect(linked).toEqual({ linkedTicket: ONE, linkedTickets: [TWO, THREE] });
  expect(chatTickets(linked).map(({ key }) => key)).toEqual(['AP-1', 'AP-2', 'AP-3']);
});

it('promotes the next ticket when the primary comes off, and drops the list once empty', () => {
  const linked = { linkedTicket: ONE, linkedTickets: [TWO, THREE] };

  expect(withoutTicket(linked, 'AP-1')).toEqual({ linkedTicket: TWO, linkedTickets: [THREE] });
  expect(withoutTicket(linked, 'AP-2')).toEqual({ linkedTicket: ONE, linkedTickets: [THREE] });
  expect(withoutTicket({ linkedTicket: ONE }, 'AP-1')).toEqual({});
});

it("reads an older instance's ticket change as one to the primary alone", () => {
  const linked = { linkedTicket: ONE, linkedTickets: [TWO, THREE] };

  // Setting the primary replaces it, and a ticket linked beside it moves up rather than twice.
  expect(relinkedTickets(linked, { linkedTicket: THREE })).toEqual({
    linkedTicket: THREE,
    linkedTickets: [TWO],
  });
  expect(relinkedTickets(linked, { linkedTicket: null })).toEqual({
    linkedTicket: TWO,
    linkedTickets: [THREE],
  });
});

it('adds, takes off and renames tickets in one change, keeping where each stands', () => {
  const linked = { linkedTicket: ONE };

  expect(
    relinkedTickets(linked, {
      linkedTickets: [TWO, { key: 'AP-1', summary: 'Parent' }],
      unlinkTicket: 'AP-2',
    }),
  ).toEqual({ linkedTicket: { key: 'AP-1', summary: 'Parent' } });
});

it('stops adding tickets at the most a chat holds', () => {
  const many = Array.from({ length: MAX_CHAT_LINKS + 2 }, (_, index) => ({ key: `AP-${index}` }));

  expect(chatTickets(many.reduce(withTicket, {}))).toHaveLength(MAX_CHAT_LINKS);
});

it('accepts the old single links beside the new lists', () => {
  const url = 'https://github.com/acme/site/pull/7';

  expect(
    ItemLinksSchema.parse({
      linkedTicket: ONE,
      linkedTickets: [TWO],
      unlinkTicket: 'AP-3',
      pullRequest: url,
      pullRequests: [url],
    }),
  ).toEqual({
    linkedTicket: ONE,
    linkedTickets: [TWO],
    unlinkTicket: 'AP-3',
    pullRequest: { number: 7, url },
    pullRequests: [{ number: 7, url }],
  });
  expect(ItemLinksSchema.safeParse({ unlinkTicket: 'not a key' }).success).toBe(false);
});
