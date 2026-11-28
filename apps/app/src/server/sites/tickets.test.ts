import { expect, test } from 'bun:test';

import { createSiteTickets, SITE_SESSION_MS } from './tickets';

const clock = () => {
  let at = 1_000_000;

  return { now: () => at, pass: (ms: number) => (at += ms) };
};

test('a ticket works once, for its own site, within a minute', () => {
  const time = clock();
  const tickets = createSiteTickets(time.now);
  const ticket = tickets.issue('board');

  expect(tickets.redeem('other', ticket)).toBe(false);
  expect(tickets.redeem('board', ticket)).toBe(true);
  expect(tickets.redeem('board', ticket)).toBe(false);

  const late = tickets.issue('board');

  time.pass(60_000);
  expect(tickets.redeem('board', late)).toBe(false);
});

test("a forged or another Visor's ticket is refused", () => {
  const tickets = createSiteTickets();
  const [expires, nonce] = tickets.issue('board').split('.');

  expect(tickets.redeem('board', `${expires}.${nonce}.forged`)).toBe(false);
  expect(tickets.redeem('board', createSiteTickets().issue('board'))).toBe(false);
  expect(tickets.redeem('board', '')).toBe(false);
});

test("a session admits every site of its Visor until it expires, and only its Visor's", () => {
  const time = clock();
  const tickets = createSiteTickets(time.now);
  const session = tickets.session();

  expect(tickets.admits(session)).toBe(true);
  expect(createSiteTickets(time.now).admits(session)).toBe(false);
  expect(tickets.admits(tickets.issue('board'))).toBe(false);
  expect(
    tickets.admits(`${Number(session.split('.')[0]) + 1}${session.slice(session.indexOf('.'))}`),
  ).toBe(false);

  time.pass(SITE_SESSION_MS);
  expect(tickets.admits(session)).toBe(false);
});

test('revoking ends every site session and unspent ticket', () => {
  const tickets = createSiteTickets();
  const session = tickets.session();
  const ticket = tickets.issue('board');

  tickets.revoke();

  expect(tickets.admits(session)).toBe(false);
  expect(tickets.redeem('board', ticket)).toBe(false);
  expect(tickets.admits(tickets.session())).toBe(true);
});
