import { afterEach, expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { generalTicket, task } from '@visor/shared/home/dashboard.fixture';
import { snoozeTimeLabel } from '@visor/shared/notifications/snooze-options';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const PROJECT = { path: '/work/shop', name: 'shop' };
const LATER = '2099-01-05T09:00:00.000Z';
const OTHER: Ticket = { ...chatTicket, key: 'chat-2', summary: 'Speed up the build' };

type OpenOptions = {
  ticket?: Ticket;
  dashboard?: Partial<Dashboard>;
  answers?: Record<string, unknown>;
};

const open = async ({ ticket = chatTicket, dashboard, answers }: OpenOptions = {}) => {
  chat = await openChat(
    conversationFixture({ ticket }),
    answers,
    dashboardFixture({ chats: [ticket], ...dashboard }),
  );

  await chat.sees('Reply to Visor...');

  return chat;
};

const toActions = async ({ press, sees }: Awaited<ReturnType<typeof open>>) => {
  await press('k', { ctrl: true });
  await press(' ');
  await press('r');
  await sees('Chat actions');
};

const toChats = async ({ press, sees }: Awaited<ReturnType<typeof open>>) => {
  await press('e', { ctrl: true });
  await sees('New chat');
};

test('lists what a chat can take, and pins it', async () => {
  const driver = await open();

  await toActions(driver);
  await driver.sees('Remove chat');

  const frame = await driver.frame();

  for (const label of [
    'Pin',
    'Snooze',
    'Archive',
    'Rename',
    'Link a todo, event, ticket or pull request',
  ]) {
    expect(frame).toContain(label);
  }

  for (const label of ['Mark done', 'Continue as chat', 'Move to project']) {
    expect(frame).not.toContain(label);
  }

  await driver.press('p');
  expect(await driver.posted('/api/pins')).toEqual({
    pin: { kind: 'item', key: 'chat-1' },
    pinned: true,
  });

  driver.showDashboard(dashboardFixture({ pins: [{ kind: 'item', key: 'chat-1' }] }));
  await toActions(driver);
  await driver.sees('Unpin');
});

test('offers a staged run its own way on, and marks it done', async () => {
  const driver = await open({ ticket: { ...generalTicket, kind: 'coding', summary: 'Ship it' } });

  await toActions(driver);
  await driver.sees('Continue as chat');
  expect(await driver.frame()).not.toContain('Rename');
  await driver.press('d');
  expect(await driver.sent('finish')).toEqual({});
  await driver.sees('Marked done.');
});

test('moves a chat to a project from the search', async () => {
  const { press, type, enter, sees, sent } = await open({ dashboard: { projects: [PROJECT] } });

  await press('p', { ctrl: true });
  await type('move to');
  await sees('Move to project');
  await enter();
  await sees('/work/shop');
  await enter();
  expect(await sent('move-to-project')).toEqual({ folder: '/work/shop' });
  await sees('Moved to shop.');
});

test('goes back from the snooze times, then snoozes until a typed one', async () => {
  const driver = await open();
  const { press, type, enter, sees, gone, posted } = driver;

  await toActions(driver);
  await press('s');
  await sees('In 4 hours');
  await press('ESCAPE');
  await sees('Remove chat');
  await enter();
  await sees('Next workday');
  await press('G');
  await press('ARROW_UP');
  await gone('Remove chat');

  for (let row = 0; row < 4; row += 1) await press('ARROW_DOWN');

  await enter();
  await sees('Snooze until then');
  await press('u', { ctrl: true });
  await type('2020-01-01 09:00');
  await sees('Choose a valid date and time in the future.');
  await press('u', { ctrl: true });
  await type('2099-01-05 09:00');
  await sees('Snooze until then');
  await enter();

  expect(await posted('/api/conversations/snooze')).toEqual({
    key: 'chat-1',
    until: new Date('2099-01-05T09:00').toISOString(),
  });
});

test('finds a snoozed chat in the list, and wakes it with the mouse', async () => {
  const driver = await open({
    dashboard: { chats: [chatTicket, { ...OTHER, snoozedUntil: LATER }] },
  });

  await toChats(driver);
  await driver.sees(snoozeTimeLabel(new Date(LATER)));
  await driver.rightClick('Speed up the build');
  await driver.click('Unsnooze');

  expect(await driver.posted('/api/conversations/snooze')).toEqual({
    key: 'chat-2',
    seconds: null,
  });
});

test('renames the chat selected in the list in the message box', async () => {
  const driver = await open({ dashboard: { chats: [chatTicket, OTHER] } });
  const { press, type, enter, sees, show, posted } = driver;

  await toChats(driver);
  await press('G');
  await press('r');
  await sees('Remove chat');
  show(conversationFixture({ ticket: OTHER }));
  await press('e');
  await sees('What the chat is called');
  await type(' twice');
  await enter();
  expect(await posted('/api/tickets/chat-2/title')).toEqual({ title: 'Speed up the build twice' });
  await sees('Reply to Visor...');
});

test('keeps a title Visor refuses, and refuses one too long itself', async () => {
  const driver = await open();
  const { press, type, enter, sees, sent, refuse } = driver;

  refuse('title', 'Not that name.');
  await toActions(driver);
  await press('e');
  await sees('What the chat is called');
  await type('x'.repeat(120));
  await enter();
  await sees('Name the chat in up to 120 characters.');
  await press('u', { ctrl: true });
  await type('Mend it');
  await enter();
  expect(await sent('title')).toEqual({ title: 'Mend it' });
  await sees('Not that name.');
  await toActions(driver);
  await press('e');
  await sees('Mend it');
});

test('removes a chat with its runs only once that is chosen', async () => {
  const run: Ticket = { ...OTHER, runOf: { key: 'chat-1', summary: 'Fix the login redirect' } };

  const driver = await open({
    dashboard: { chats: [chatTicket, run] },
    answers: {
      '/api/tickets/chat-1/remove': {
        runs: [{ key: 'chat-2', title: 'Speed up the build', live: false }],
        choice: {
          label: 'Remove its run too',
          description: 'Its run goes with it.',
          off: 'The run stays in your list.',
          ticked: false,
        },
        ok: true,
        stayed: [],
      },
    },
  });

  const { press, enter, sees, sent, wasSent } = driver;

  await toActions(driver);
  await press('x');
  await sees('Remove this chat?');
  await sees('Its artifacts are');
  await sees('The run stays in your list.');
  await enter();
  await sees('Rename');
  await enter();
  await sees('Remove its run too');
  expect(wasSent('remove')).toBe(false);
  await press('j');
  await enter();
  await press('j');
  await enter();
  expect(await sent('remove')).toEqual({ runs: true, seen: ['chat-2'] });
  await sees('Removed.');
  await sees('What should change in');
});

test('enter in a pop-up of a chat whose removal just ended does not start a new one', async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();
  const driver = await open({ answers: { '/api/tickets/chat-1/remove': () => promise } });
  const { click, enter, gone, press, sees, type } = driver;

  await press('p', { ctrl: true });
  await sees('Switch chats');
  await type('New chat');
  await enter();
  await sees('enter Start');
  await type('Half an idea');
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await type('Fix the login');
  await click('Fix the login redirect');
  await sees('Reply to Visor...');
  await toActions(driver);
  await press('x');
  await sees('Remove this chat?');
  await press('j');
  await enter();
  await gone('Remove this chat?');
  await press(' ');
  await press('u');
  await sees('Context');
  resolve(Response.json({ ok: true, stayed: [] }));
  await sees('Removed.');
  await sees('Half an idea');
  await enter();
  await type(' and the rest');
  await sees('Half an idea and the rest');
});

test('deletes a local task, unless it changed since the question came up', async () => {
  const board = (revision: number) =>
    dashboardFixture({
      tickets: [generalTicket],
      localTasks: [{ ...task, revision }],
    });

  const driver = await open({ dashboard: board(1) });
  const { press, enter, sees, posted, showDashboard } = driver;

  await toChats(driver);
  await press('k');
  await press('r');
  await sees('Delete local task');
  await press('x');
  await sees('Running work stops');
  showDashboard(board(2));
  await sees('The task changed.');
  await press('ESCAPE');
  await sees('Continue as chat');
  await press('x');
  await sees('Running work stops');
  await press('j');
  await enter();
  expect(await posted(`/api/local-tasks/${task.id}/delete`)).toEqual({ revision: 2 });
});

test('the Actions hint takes the row that is lit, after the one chosen left the list', async () => {
  const waiting = (key: string, summary: string): Ticket => ({
    ...chatTicket,
    key,
    summary,
    status: 'approval',
  });

  const chats = [chatTicket, waiting('chat-2', 'Speed up the build'), waiting('chat-3', 'Sort it')];
  const { click, gone, press, sees, showDashboard } = await open({ dashboard: { chats } });

  await press('k', { ctrl: true });
  await press(' ');
  await sees('New chat');
  await press('n');
  await sees('Sort it');
  await press('k', { ctrl: true });
  await sees('r Actions');
  await press('j');
  showDashboard(dashboardFixture({ chats: chats.slice(0, 2) }));
  await gone('Sort it');
  await click('r Actions');
  await sees('Chat actions');
});

test("copies a ticket's key and link, and each pull request's", async () => {
  const url = 'https://github.com/aperture/portals/pull/12';

  const driver = await open({
    ticket: { ...chatTicket, key: 'PROJ-1', source: 'jira', pullRequests: [{ number: 12, url }] },
    answers: {
      '/api/tickets/PROJ-1/links': {
        ticketId: 'PROJ-1',
        identity: null,
        repository: { state: 'unavailable', reason: 'None.' },
        jira: { state: 'available', url: 'https://aperture.atlassian.net/browse/PROJ-1' },
        github: { state: 'unavailable', reason: 'None.' },
      },
    },
  });

  await toActions(driver);
  await driver.press('y');
  await driver.sees('Copy ticket key');
  await driver.click('Copy ticket link');
  await driver.sees('Copied https://aperture.atlassian.net/browse/PROJ-1');
  await driver.press('y');
  await driver.click('Copy portals#12 link');
  await driver.sees(`Copied ${url}`);
});

test('a chat with nothing to copy does not offer it', async () => {
  const driver = await open({ ticket: { ...chatTicket, source: 'local' } });

  await toActions(driver);
  await driver.sees('Remove chat');
  expect(await driver.frame()).not.toContain('Copy...');
});
