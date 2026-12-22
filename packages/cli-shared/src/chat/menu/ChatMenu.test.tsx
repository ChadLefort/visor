import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import { ticketPath } from '@visor/shared/chats/ticket-path';

import { fixtureBackend } from '../backend/backend.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

const openMenu = async () => {
  const backend = fixtureBackend();

  cleanups.push(backend.close);
  backend.show('/api/events', dashboardFixture());
  backend.show(`${ticketPath(chatTicket.key)}/events`, conversationFixture());

  const page = await openShell({
    definition: { sections: [], views: sharedViews, worktree: { label: 'Worktree' } },
    chats: backend.chats,
    initialView: { name: 'chat-menu' },
  });

  cleanups.push(page.leave);
  await page.sees('Fix the login redirect');

  return page;
};

test('a chat opens from its row', async () => {
  const page = await openMenu();

  await page.click('Fix the login redirect');
  await page.sees('The redirect drops the path.');
});

test('n starts a new chat', async () => {
  const page = await openMenu();

  await page.press('n');
  await page.gone('Fix the login redirect  ');
  expect(await page.frame()).not.toContain('The redirect drops the path.');
});
