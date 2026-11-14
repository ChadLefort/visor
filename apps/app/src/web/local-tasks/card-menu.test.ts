import { expect, it } from 'bun:test';

import { boardCards } from '@visor/shared/tasks/task-board';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';

import { ticketMenuSections } from '@/web/tickets/ticket-menu';

import { cardMenuSections } from './card-menu';
import { dashboard, generalTicket } from './test-fixtures';

const ids = (sections: ContextMenuSections) =>
  sections.map((section) => section.flatMap((item) => (item ? [item.id] : [])));

const noop = () => {};

const menu = (card: ReturnType<typeof boardCards>[number], canStart = true) =>
  cardMenuSections({
    card,
    canStart,
    moveMenu: { id: 'move', label: 'Move' },
    onOpen: noop,
    onStart: noop,
    onEdit: noop,
    onDelete: noop,
  });

it('offers start, edit, move and delete for a local draft', () => {
  const [draft] = boardCards(dashboard);

  if (!draft) throw new Error('Expected a draft card.');

  expect(ids(menu(draft))).toEqual([['start', 'edit'], ['move'], [], ['delete']]);
  expect(menu(draft, false)[0]?.[1]).toMatchObject({ id: 'start', isDisabled: true });
});

it('offers opening, links and the key for a started Jira ticket', () => {
  const ticket = {
    ...generalTicket,
    key: 'PROJ-7',
    source: 'jira' as const,
    kind: 'coding' as const,
    pullRequest: { number: 42, url: 'https://github.com/example/site/pull/42' },
  };

  const card = boardCards({ ...dashboard, localTasks: [], tickets: [ticket] })[0];

  if (!card) throw new Error('Expected a ticket card.');

  expect(ids(menu(card))).toEqual([['open'], ['move'], ['copy-key', 'pull-request-0'], []]);

  expect(
    ids(ticketMenuSections({ ticket, onOpen: noop, readLinks: () => Promise.reject() })),
  ).toEqual([['open'], ['jira', 'pull-request-0'], ['copy-key', 'copy-link'], []]);

  expect(
    ids(
      ticketMenuSections({
        ticket,
        onOpen: noop,
        readLinks: () => Promise.reject(),
        onRemove: noop,
      }),
    ),
  ).toEqual([['open'], ['jira', 'pull-request-0'], ['copy-key', 'copy-link'], ['remove']]);
});
