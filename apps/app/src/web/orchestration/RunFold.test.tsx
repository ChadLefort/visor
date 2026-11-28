/** @vitest-environment happy-dom */
import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Ticket } from '@visor/shared/types';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { ConversationList } from '~/web/conversation-list/ConversationList';
import { renderSidebar } from '~/web/conversation-list/SidebarWorkspace.fixture';
import { clearSelection } from '~/web/conversation-list/store';
import { generalTicket } from '~/web/local-tasks/test-fixtures';
import { renderWebComponent } from '~/web/testing/render.fixture';
import { TicketItem } from '~/web/tickets/TicketItem';

afterEach(clearSelection);

// React Aria reads Cmd on a Mac and Ctrl elsewhere.
const TOGGLE = /^Mac/i.test(navigator.platform) ? 'Meta' : 'Control';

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
  'Port the chamber fixtures, a run of Rework the chamber loader',
  'Write the migration notes on Tower, a run of Rework the chamber loader',
];

it('folds the runs under their orchestrator in Needs you, open while one waits, and nowhere else', async () => {
  await renderSidebar('runs');

  const names = await waitFor(() => {
    const found = rowNames(needsYou());

    expect(found.some((name) => name?.includes('Rework the chamber loader'))).toBe(true);

    return found;
  });

  const at = names.findIndex((name) => name?.startsWith('Rework the chamber loader'));

  expect(names.slice(at + 1, at + 5)).toEqual(RUNS);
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
  const pill = await waitFor(() => within(needsYou()).getByRole('button', { name: '4 runs' }));

  expect(pill.getAttribute('aria-expanded')).toBe('true');
  await view.user.click(pill);
  await waitFor(() =>
    expect(rowNames(needsYou()).some((name) => RUNS.includes(name ?? ''))).toBe(false),
  );
  expect(
    within(needsYou()).getByRole('button', { name: '4 runs' }).getAttribute('aria-expanded'),
  ).toBe('false');

  await view.user.click(within(needsYou()).getByRole('button', { name: '4 runs' }));

  const run = await waitFor(() => within(needsYou()).getByRole('row', { name: RUNS[1] }));

  await view.user.click(run);
  await waitFor(() => expect(view.path()).toEndWith('/chat-loader-modules'));
  // The open run shows under its orchestrator in Needs you and in its project, which lists the
  // orchestrator too, and has no row of its own.
  expect(
    screen
      .queryAllByRole('row', { name: RUNS[1] })
      .map((row) => row.closest('[role="grid"]')?.getAttribute('aria-label')),
  ).toEqual(['Needs you', 'chambers chats']);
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

it('opens a run on another instance there, and never picks it', async () => {
  const opened: string[] = [];
  const view = await renderSidebar('runs', { desktop: fakeDesktopBridge() });

  restoreAfterTest(() => mock.restore());
  spyOn(window, 'open').mockImplementation((url) => {
    opened.push(String(url));

    return null;
  });

  const remote = await waitFor(() => within(needsYou()).getByRole('row', { name: RUNS[3] }));
  // It ends with Tower's badge alone, named for a screen reader, which takes no focus of its own.
  const mark = within(remote).getByRole('img', { name: 'On Tower' });

  expect(mark.textContent).toBe('T');
  expect(mark.getAttribute('title')).toBe('Tower');
  expect(mark.querySelector('[tabindex]') ?? mark.getAttribute('tabindex')).toBeNull();
  expect(remote.querySelector('.ticket-summary')?.nextElementSibling).toBe(mark);

  await view.user.click(remote);
  await waitFor(() =>
    expect(opened).toEqual(['https://tower.example.test/chat/chat-remote-notes']),
  );

  // Cmd or Ctrl picks rows; this one isn't a conversation here, so it stays unpicked.
  await view.user.keyboard(`{${TOGGLE}>}`);
  await view.user.click(remote);
  await view.user.keyboard(`{/${TOGGLE}}`);
  expect(remote.getAttribute('aria-selected')).not.toBe('true');
});

// The mark just before a row's title, after its status: a provider's, which is an svg, or none.
const markBeforeTitle = (row: HTMLElement) =>
  row.querySelector('.ticket-summary')?.previousElementSibling?.tagName.toLowerCase();

it("shows each run's provider and where it runs, this instance included, and no project icon", async () => {
  await renderSidebar('runs');

  const here = await waitFor(() => within(needsYou()).getByRole('row', { name: RUNS[0] }));
  const elsewhere = within(needsYou()).getByRole('row', { name: RUNS[2] });
  const remote = within(needsYou()).getByRole('row', { name: RUNS[3] });

  // This instance is linked to Tower and others, so its own runs say they're on it too.
  const mark = await waitFor(() => within(here).getByRole('img', { name: 'On MacBook' }));

  expect(here.querySelector('.ticket-summary')?.nextElementSibling).toBe(mark);
  expect(within(remote).getByRole('img', { name: 'On Tower' })).toBeTruthy();

  // The provider's mark sits after the status, where it has one, and a project never shows.
  expect(markBeforeTitle(here)).toBe('svg');
  expect(markBeforeTitle(remote)).toBe('svg');
  expect(markBeforeTitle(elsewhere)).not.toBe('svg');
  expect(elsewhere.querySelector('.run-row-project')).toBeNull();
  expect(within(elsewhere).queryByRole('img', { name: 'fixtures' })).toBeNull();
});
