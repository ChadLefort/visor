/** @jest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Ticket } from '@visor/shared/types';

import { ConversationList } from '@/web/conversation-list/ConversationList';
import { renderSidebar } from '@/web/conversation-list/SidebarWorkspace.fixture';
import { clearSelection } from '@/web/conversation-list/store';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';
import { TicketItem } from '@/web/tickets/TicketItem';

afterEach(clearSelection);

const SIDEBAR = '.desktop-ticket-sidebar';

const rowNames = (list: HTMLElement) =>
  within(list)
    .queryAllByRole('row')
    .map((row) => row.getAttribute('aria-label') ?? row.textContent);

const needsYou = () => {
  const sidebar = document.querySelector<HTMLElement>(SIDEBAR);

  if (!sidebar) throw new Error('The sidebar is missing.');

  return within(sidebar).getByRole('grid', { name: 'Needs you' });
};

const RUNS = [
  'Update the loader tests, a run of Rework the chamber loader',
  'Split the loader into modules, a run of Rework the chamber loader',
  'Port the chamber fixtures, a run of Rework the chamber loader, in fixtures',
];

it('folds the runs under their orchestrator in Needs you, open while one waits, and nowhere else', async () => {
  await renderSidebar('runs');

  const names = await waitFor(() => {
    const found = rowNames(needsYou());

    expect(found.some((name) => name?.includes('Rework the chamber loader'))).toBe(true);

    return found;
  });

  const at = names.findIndex((name) => name?.startsWith('Rework the chamber loader'));

  expect(names.slice(at + 1, at + 4)).toEqual(RUNS);
  // Its row says which run needs the owner.
  expect(within(needsYou()).getAllByText('Update the loader tests asks a question').length).toBe(1);

  // No run has a row of its own anywhere else.
  const sidebar = document.querySelector<HTMLElement>(SIDEBAR);

  for (const run of ['Update the loader tests', 'Split the loader into modules'])
    expect(
      within(sidebar ?? document.body)
        .getAllByRole('row')
        .filter((row) => row.querySelector('.ticket-summary')?.textContent === run),
    ).toHaveLength(1);
});

it('folds and unfolds the runs with the pill, and a run row opens the run', async () => {
  const view = await renderSidebar('runs');
  const pill = await waitFor(() => within(needsYou()).getByRole('button', { name: '3 runs' }));

  expect(pill.getAttribute('aria-expanded')).toBe('true');
  await view.user.click(pill);
  await waitFor(() =>
    expect(rowNames(needsYou()).some((name) => RUNS.includes(name ?? ''))).toBe(false),
  );
  expect(
    within(needsYou()).getByRole('button', { name: '3 runs' }).getAttribute('aria-expanded'),
  ).toBe('false');

  await view.user.click(within(needsYou()).getByRole('button', { name: '3 runs' }));

  const run = await waitFor(() => within(needsYou()).getByRole('row', { name: RUNS[1] }));

  await view.user.click(run);
  await waitFor(() => expect(view.path()).toEndWith('/chat-loader-modules'));
  expect(screen.queryAllByRole('row', { name: RUNS[1] })).toHaveLength(1);
});

it("names a run's own row with whose run it is, where its orchestrator has no row", async () => {
  const run: Ticket = {
    ...generalTicket,
    kind: 'coding',
    key: 'TEST-461',
    summary: 'Update the loader tests',
    runOf: { key: 'chat-loader', summary: 'Rework the chamber loader' },
  };

  await renderWebComponent(
    <ConversationList aria-label="Tickets" selected="">
      <TicketItem ticket={run} selected={false} onSelect={() => {}} />
    </ConversationList>,
  );

  expect(screen.getByRole('row').getAttribute('aria-label')).toContain(
    'a run of Rework the chamber loader',
  );
});
