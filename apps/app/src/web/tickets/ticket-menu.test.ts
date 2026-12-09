import { afterEach, expect, it } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';

import { ticketMenuSections } from './ticket-menu';

let copied: string[] = [];

Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (text: string) => void copied.push(text) },
});

afterEach(() => {
  copied = [];
});

const menu = (ticket: Ticket) =>
  ticketMenuSections({
    ticket,
    onOpen: () => undefined,
    readLinks: () => Promise.reject(new Error('No Jira links in this fixture')),
  })
    .flat()
    .filter((item): item is ContextMenuItem => Boolean(item));

it('copies each linked pull request number and link from the sidebar menu', () => {
  const items = menu({
    ...generalTicket,
    pullRequests: [
      { number: 12, url: 'https://github.com/first/app/pull/12' },
      { number: 7, url: 'https://github.com/second/app/pull/7' },
    ],
  });

  const copy = (label: string) => items.find((item) => item.label === label)?.onAction?.();

  expect(items.filter((item) => item.id.startsWith('copy')).map((item) => item.label)).toEqual([
    'Copy first/app#12 number',
    'Copy first/app#12 link',
    'Copy second/app#7 number',
    'Copy second/app#7 link',
  ]);

  copy('Copy second/app#7 number');
  copy('Copy first/app#12 link');
  expect(copied).toEqual(['#7', 'https://github.com/first/app/pull/12']);
});

it('offers no pull request copies for a chat without one', () => {
  expect(menu(generalTicket).some((item) => item.id.startsWith('copy'))).toBe(false);
});
