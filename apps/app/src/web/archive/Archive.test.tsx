/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { renderNeedsSidebar } from '~/web/tickets/needs-sidebar.fixture';

const sidebar = () => {
  const element = document.querySelector<HTMLElement>('.desktop-ticket-sidebar');

  if (!element) throw new Error('The sidebar is missing.');

  return element;
};

const toggle = () =>
  [...sidebar().querySelectorAll<HTMLElement>('.ticket-heading-toggle')].find((button) =>
    button.textContent?.includes('Archived'),
  );

const summaries = () =>
  [...sidebar().querySelectorAll('.ticket-summary')].map((row) => row.textContent);

const row = (summary: string) => {
  const found = within(sidebar())
    .getAllByRole('row')
    .find((item) => item.querySelector('.ticket-summary')?.textContent === summary);

  if (!found) throw new Error(`The ${summary} row is missing.`);

  return found;
};

it('keeps archived chats folded away at the bottom, and archives or brings one back in one click', async () => {
  const { user, archiveRequests } = await renderNeedsSidebar({ archived: true });

  await waitFor(() => expect(toggle()).toBeDefined());
  expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
  expect(summaries()).not.toContain('Archived run');

  await user.click(toggle() ?? sidebar());

  const unarchive = await screen.findByRole('button', { name: 'Unarchive Archived run' });

  expect(summaries().filter((summary) => summary === 'Archived run')).toHaveLength(1);
  await user.click(unarchive);
  await waitFor(() => expect(archiveRequests).toHaveLength(1));
  expect(archiveRequests[0]).toEqual({ key: 'chat-archived', archived: false });

  await user.pointer({ keys: '[MouseRight]', target: row('Standup') });

  const menu = await waitFor(() => {
    const popover = document.querySelector<HTMLElement>('.popover.context-menu');

    if (!popover) throw new Error('The context menu is closed.');

    return popover;
  });

  await user.click(within(menu).getByRole('menuitem', { name: 'Archive' }));
  await waitFor(() => expect(archiveRequests).toHaveLength(2));
  expect(archiveRequests[1]).toEqual({ key: 'chat-finished', archived: true });
});

const heading = (label: string) =>
  [...sidebar().querySelectorAll<HTMLElement>('.ticket-heading-toggle')].find((button) =>
    button.textContent?.includes(label),
  );

// How many a section lists, from its heading's count, none when it's gone.
const counted = (label: string) =>
  Number(heading(label)?.querySelector('.subtle-count')?.textContent ?? 0);

const openMenuItem = async (
  user: Awaited<ReturnType<typeof renderNeedsSidebar>>['user'],
  name: string,
) => {
  await user.pointer({ keys: '[MouseRight]', target: row('Standup') });

  const menu = await waitFor(() => {
    const popover = document.querySelector<HTMLElement>('.popover.context-menu');

    if (!popover) throw new Error('The context menu is closed.');

    return popover;
  });

  await user.click(within(menu).getByRole('menuitem', { name }));
};

it('moves an archived chat on the answer to its own write, without reading the dashboard again', async () => {
  const { user, archiveRequests } = await renderNeedsSidebar({ holdReads: true });

  expect(counted('Archived')).toBe(0);
  await openMenuItem(user, 'Archive');
  await waitFor(() => expect(counted('Archived')).toBe(1));
  expect(archiveRequests).toEqual([{ key: 'chat-finished', archived: true }]);

  await user.click(heading('Archived') ?? sidebar());
  await user.click(await screen.findByRole('button', { name: 'Unarchive Standup' }));
  await waitFor(() => expect(counted('Archived')).toBe(0));
  expect(summaries()).toContain('Standup');
});

it('moves a snoozed chat on the answer to its own write, without reading the dashboard again', async () => {
  const { user, snoozeRequests } = await renderNeedsSidebar({ holdReads: true });

  const before = counted('Snoozed');

  await openMenuItem(user, 'Snooze');
  await user.click(await screen.findByRole('button', { name: /^In 1 hour/ }));
  await waitFor(() => expect(counted('Snoozed')).toBe(before + 1));
  expect(snoozeRequests).toEqual([{ key: 'chat-finished', until: expect.any(String) }]);

  await user.click(await screen.findByRole('button', { name: 'Unsnooze Standup' }));
  await waitFor(() => expect(counted('Snoozed')).toBe(before));
  expect(snoozeRequests.at(-1)).toEqual({ key: 'chat-finished', seconds: null });
});

const archivedRows = () =>
  within(screen.getByRole('grid', { name: 'Archived conversations' })).queryAllByRole('row');

it('reads archived chats 50 at a time, and Show more goes once there are no more', async () => {
  const { user } = await renderNeedsSidebar({ manyArchived: 60 });

  await waitFor(() => expect(counted('Archived')).toBe(60));
  await user.click(heading('Archived') ?? sidebar());
  await waitFor(() => expect(archivedRows()).toHaveLength(50));
  await user.click(screen.getByRole('button', { name: 'Show more' }));
  await waitFor(() => expect(archivedRows()).toHaveLength(60));
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});

it('keeps the rows it has when Show more fails, and Try again reads the rest', async () => {
  let fails = true;
  const { user } = await renderNeedsSidebar({ manyArchived: 60, moreFails: () => fails });

  await waitFor(() => expect(counted('Archived')).toBe(60));
  await user.click(heading('Archived') ?? sidebar());
  await waitFor(() => expect(archivedRows()).toHaveLength(50));
  await user.click(screen.getByRole('button', { name: 'Show more' }));

  const retry = await screen.findByRole('button', { name: 'Try again' });

  expect(screen.getByText("Couldn't show more archived conversations")).toBeDefined();
  expect(archivedRows()).toHaveLength(50);
  fails = false;
  await user.click(retry);
  await waitFor(() => expect(archivedRows()).toHaveLength(60));
});
