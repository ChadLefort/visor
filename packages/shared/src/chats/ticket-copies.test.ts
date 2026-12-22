import { expect, test } from 'bun:test';

import { generalTicket } from '../home/dashboard.fixture';
import { ticketCopies } from './ticket-copies';

const pullRequest = {
  number: 12,
  url: 'https://github.com/aperture/portals/pull/12',
  repository: 'aperture/portals',
  title: 'Keep the portal color',
};

test('a Jira ticket offers its key and link, and each pull request its number and link', () => {
  const copies = ticketCopies({ ...generalTicket, key: 'PROJ-1', source: 'jira', pullRequest });

  expect(copies.map((copy) => ('text' in copy ? copy.text : copy.what))).toEqual([
    'PROJ-1',
    'ticket-link',
    '#12',
    pullRequest.url,
  ]);
});

test('a chat without pull requests has nothing to copy', () => {
  expect(ticketCopies({ ...generalTicket, source: 'local' })).toEqual([]);
});
