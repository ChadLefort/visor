import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import { openChat } from '@visor/cli-shared/chat/app/chat-driver.fixture';
import { fixtureBackend } from '@visor/cli-shared/chat/backend/backend.fixture';
import {
  chatTicket,
  conversationFixture,
  dashboardFixture,
} from '@visor/cli-shared/chat/backend/conversation.fixture';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { usageFixture } from '@visor/cli-shared/features/ai-usage/client.fixture';
import { githubFixture, pullFixture } from '@visor/cli-shared/features/github/client.fixture';
import { worktreesFixture } from '@visor/cli-shared/views/worktrees/worktrees.fixture';
import { ticketPath } from '@visor/shared/chats/ticket-path';

import { sharedSections } from '../app/sections';

const definition = {
  sections: [Object.values(sharedSections)],
  views: sharedViews,
};

const originalEnv = { ...process.env };

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();

  restoreEnv(originalEnv);
});

const openVisor = async (given: Partial<Parameters<typeof openShell>[0]> = {}) => {
  const { github, approved } = githubFixture({
    mine: [pullFixture(405, 'Load every test in one query', { checks: 'failed' })],
    reviews: [pullFixture(412, 'Keep the login path', { author: 'glados', review: 'required' })],
    log: 'the cake is a lie',
  });

  const page = await openShell({ definition, github, usage: usageFixture(() => []), ...given });

  cleanups.push(page.leave);

  return { ...page, approved };
};

test('space lists the places to go, and one of their keys goes there', async () => {
  const page = await openVisor();

  await page.sees('Needs you  2');
  await page.press(' ');
  await page.sees('Anything, by name');
  expect(await page.frame()).not.toContain('On this page');
  await page.press('g');
  await page.gone('Anything, by name');
  await page.sees('What 412 does.');
});

test('a shortcut typed in one go lands, though the list was never drawn', async () => {
  const page = await openVisor();

  await page.sees('Needs you  2');
  await page.type(' g');
  await page.sees('What 412 does.');
});

test('space lists what the page can do, and a key two things share goes to the place', async () => {
  const page = await openVisor({ initialView: { name: 'github' } });

  await page.sees('What 412 does.');
  await page.press(' ');
  await page.sees('On this page');
  await page.click('Approve');
  await page.sees('Approve #412?');
  await page.press('ESCAPE');
  await page.gone('Approve #412?');

  await page.click('space Keys');
  await page.sees('On this page');
  await page.press('a');
  await page.gone('What 412 does.');
  expect(page.approved).toEqual([]);
});

test('ctrl-p finds a pull request by name, and going back lands in its section', async () => {
  const page = await openVisor();

  await page.sees('Needs you  2');
  await page.press('p', { ctrl: true });
  await page.sees('Go to');
  await page.searchFor('one query');
  await page.gone('Pages');
  await page.enter();
  await page.sees('What 405 does.');
  await page.press('q');
  await page.sees('What 412 does.');
});

test('ctrl-p finds a chat and a worktree, and opens them', async () => {
  const backend = fixtureBackend();
  const fixture = await worktreesFixture();

  cleanups.push(backend.close, fixture.remove);
  backend.show('/api/events', dashboardFixture());
  backend.show(`${ticketPath(chatTicket.key)}/events`, conversationFixture());

  const page = await openVisor({
    chats: backend.chats,
    managed: fixture.managed,
    worktree: { repo: fixture.repo, root: fixture.root },
  });

  await page.sees('Needs you');
  await page.press('p', { ctrl: true });
  await page.searchFor('hosted');
  await page.until((frame) => frame.split('hosted').length > 3);
  await page.enter();
  await page.sees('Port 3001');

  await page.press('p', { ctrl: true });
  await page.searchFor('redirect');
  await page.sees('Fix the login redirect');
  await page.enter();
  await page.sees('The redirect drops the path.');
});

test('a click on the rail opens that section, from inside another one too', async () => {
  const page = await openVisor();

  await page.sees('Needs you  2');
  await page.click('GitHub');
  await page.sees('What 412 does.');
  await page.press('h', { ctrl: true });
  await page.click('Tools');
  await page.sees('Fresh install');
});

test('a click on a row gives the page the keys', async () => {
  const page = await openVisor();

  await page.sees('Needs you  2');
  await page.click('Keep the login path');
  await page.sees('What 412 does.');
  await page.press('a');
  await page.sees('Approve #412?');
});

test('Tab leaves a list for the rail', async () => {
  const page = await openVisor();

  await page.sees('Needs you  2');
  await page.press('g');
  await page.sees('What 412 does.');
  await page.press('TAB');
  await page.press('t');
  await page.sees('Fresh install');
});

test('a space typed into the log filter filters', async () => {
  const page = await openVisor({
    initialView: { name: 'github-log-viewer', repo: 'aperture/portals', jobId: 1, jobName: 'Test' },
  });

  await page.sees('the cake is a lie');
  await page.press('/');
  await page.type('cake is');
  await page.sees('1/1 lines');
  expect(await page.frame()).not.toContain('Anything, by name');
});

test('over a chat, space lists only what the page can do, and ctrl-p opens the chat search', async () => {
  const page = await openChat(
    conversationFixture({
      messages: [
        {
          id: 'a',
          role: 'assistant',
          text: 'See [the pull](https://github.com/aperture/portals/pull/412).',
        },
      ],
    }),
    undefined,
    undefined,
    { ...definition, sections: [] },
  );

  cleanups.push(page.close);
  await page.click('the pull');
  await page.sees('This fixture has no GitHub.');
  await page.press(' ');
  await page.sees('Anything, by name');
  expect(await page.frame()).not.toContain('Worktrees');
  await page.press('p', { ctrl: true });
  await page.sees('Switch chats, find work or run a command');
});
