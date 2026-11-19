/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { renderSidebar } from './SidebarWorkspace.fixture';
import { clearSelection } from './store';

// The picks live in a module store the preload doesn't reset.
afterEach(clearSelection);

// React Aria reads Cmd on a Mac and Ctrl elsewhere.
const TOGGLE = /^Mac/i.test(navigator.platform) ? 'Meta' : 'Control';

const SIDEBAR = '.desktop-ticket-sidebar';

type Sidebar = Awaited<ReturnType<typeof renderSidebar>>;

const row = (summary: string) => {
  const found = [...document.querySelectorAll<HTMLElement>(`${SIDEBAR} [role="row"]`)].find(
    (item) => item.querySelector('.ticket-summary')?.textContent === summary,
  );

  if (!found) throw new Error(`The ${summary} row is missing.`);

  return found;
};

const click = async ({ user }: Sidebar, summary: string, held?: string) => {
  if (held) await user.keyboard(`{${held}>}`);

  await user.click(row(summary));

  if (held) await user.keyboard(`{/${held}}`);
};

const rightClick = ({ user }: Sidebar, summary: string) =>
  user.pointer({ keys: '[MouseRight]', target: row(summary) });

// Rows shown as picked: a row a plain press opened is only the open page.
const picked = () =>
  [
    ...document.querySelectorAll(
      `${SIDEBAR} .conversation-list:not([data-opened]) [role="row"][aria-selected="true"]`,
    ),
  ].map((item) => item.querySelector('.ticket-summary')?.textContent);

const menu = () => document.querySelector('.popover.context-menu');

const menuItems = () =>
  screen.getAllByRole('menuitem').map((item) => item.querySelector('[slot="label"]')?.textContent);

const waitForPicked = (count: number) => waitFor(() => expect(picked()).toHaveLength(count));

const pickWithModifiers = async (sidebar: Sidebar) => {
  // A plain click opens the row, as it always has, and shows it only as the open page.
  await click(sidebar, 'Approve implementation');
  await waitFor(() => expect(sidebar.path()).toBe('/development/local-approval'));
  expect(picked()).toEqual([]);

  // Cmd adds to the open row without opening anything, and Shift runs on from the last Cmd-click.
  await click(sidebar, 'Resolve blocker', TOGGLE);
  await waitForPicked(2);
  await click(sidebar, 'Standup', 'Shift');
  await waitForPicked(4);
  expect(picked()).toEqual([
    'Approve implementation',
    'Resolve blocker',
    'Waiting for direction',
    'Standup',
  ]);
  expect(sidebar.path()).toBe('/development/local-approval');
};

const bulkMenu = async (sidebar: Sidebar) => {
  await rightClick(sidebar, 'Standup');
  await waitFor(() => expect(menu()).not.toBeNull());
  expect(menuItems()).toEqual(['Pin', 'Snooze', 'Archive', 'Remove 4 conversations']);

  // The first Esc closes the menu and the next lets the selection go.
  await sidebar.user.keyboard('{Escape}');
  await waitFor(() => expect(menu()).toBeNull());
  expect(picked()).toHaveLength(4);
  // The menu gives focus back to the row once it has gone.
  await waitFor(() =>
    expect(document.activeElement?.closest(`${SIDEBAR} [role="grid"]`)).not.toBeNull(),
  );
  await sidebar.user.keyboard('{Escape}');
  await waitForPicked(0);
};

const otherLists = async (sidebar: Sidebar) => {
  // Picking in another list lets go of the first, and a right-click outside the pick is its own.
  await click(sidebar, 'Resolve blocker', TOGGLE);
  await click(sidebar, 'Standup', TOGGLE);
  await waitForPicked(2);
  await click(sidebar, 'Idle ticket', TOGGLE);
  await waitFor(() =>
    expect(document.querySelectorAll(`${SIDEBAR} [aria-selected="true"]`)).toHaveLength(1),
  );
  expect(picked()).toEqual(['Idle ticket']);
  await click(sidebar, 'Resolve blocker', TOGGLE);
  await waitForPicked(1);
  await rightClick(sidebar, 'Standup');
  await waitFor(() => expect(menu()).not.toBeNull());
  expect(menuItems()).toContain('Remove chat');
  expect(picked()).toEqual([]);
  await sidebar.user.keyboard('{Escape}');
  await waitFor(() => expect(menu()).toBeNull());
};

const extendWithKeys = async (sidebar: Sidebar) => {
  await click(sidebar, 'Standup');
  await waitFor(() => expect(sidebar.path()).toBe('/chat/chat-finished'));
  await sidebar.user.keyboard('{Shift>}{ArrowDown}{/Shift}');
  await waitForPicked(2);
  expect(picked()).toEqual(['Standup', 'Project response']);
  expect(sidebar.path()).toBe('/chat/chat-finished');
};

it('picks sidebar rows with Cmd, Shift and the arrows and acts on them from one menu', async () => {
  const sidebar = await renderSidebar();

  await pickWithModifiers(sidebar);
  await bulkMenu(sidebar);
  await otherLists(sidebar);
  await extendWithKeys(sidebar);
});
