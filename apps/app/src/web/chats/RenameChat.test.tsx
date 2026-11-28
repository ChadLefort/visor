/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { renderSidebar } from '~/web/conversation-list/SidebarWorkspace.fixture';

type Sidebar = Awaited<ReturnType<typeof renderSidebar>>;

const row = (summary: string) =>
  [...document.querySelectorAll<HTMLElement>('.desktop-ticket-sidebar [role="row"]')].find(
    (item) => item.querySelector('.ticket-summary')?.textContent === summary,
  );

const box = () => document.querySelector('.rename-chat-box');

const openRename = async ({ user }: Sidebar, summary: string) => {
  const target = row(summary);

  if (!target) throw new Error(`The ${summary} row is missing.`);

  await user.pointer({ keys: '[MouseRight]', target });
  await waitFor(() => expect(document.querySelector('.popover.context-menu')).not.toBeNull());
  await user.click(screen.getByRole('menuitem', { name: 'Rename' }));

  const name = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Chat name' });

  expect(name.value).toBe(summary);

  // Types over the whole name; that the box opens focused on it is in the Chrome test.
  return (text: string) =>
    user.type(name, text, { initialSelectionStart: 0, initialSelectionEnd: summary.length });
};

it('renames a chat from its row menu, and Escape keeps the old name', async () => {
  const sidebar = await renderSidebar();
  const { titles } = sidebar;

  const rename = await openRename(sidebar, 'Standup');

  await rename('Morning sync{Enter}');
  await waitFor(() => expect(box()).toBeNull());
  await waitFor(() => {
    expect(row('Morning sync')).toBeDefined();
    expect(row('Standup')).toBeUndefined();
  });
  expect([...titles]).toEqual([['chat-finished', 'Morning sync']]);

  const cancel = await openRename(sidebar, 'Morning sync');

  await cancel('Not this{Escape}');
  await waitFor(() => expect(box()).toBeNull());
  expect([...titles]).toEqual([['chat-finished', 'Morning sync']]);
  expect(row('Morning sync')).toBeDefined();
  await waitFor(() => expect(row('Morning sync')?.contains(document.activeElement)).toBe(true));
});
