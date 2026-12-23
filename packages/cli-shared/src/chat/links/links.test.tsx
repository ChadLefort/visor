import { afterEach, expect, test } from 'bun:test';

import { ticketPath } from '@visor/shared/chats/ticket-path';

import { openChat } from '../app/chat-driver.fixture';
import { withJira } from '../app/screens.fixture';
import { NO_BROWSER } from '../backend/backend.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

const available = (url: string) => ({ state: 'available', url });

const unavailable = { state: 'unavailable', reason: 'None' };

const PULL = 'https://github.com/aperture/portals/pull/12';

const KEY = 'chat-5b0f6a52-3c1d-4e8a-9f27-0a6b1c2d3e4f';

const linkedChat = { ...chatTicket, key: KEY };

const linksAnswer = (changes: object = {}) => ({
  ticketId: KEY,
  identity: null,
  jira: unavailable,
  github: unavailable,
  repository: unavailable,
  ...changes,
});

const externalLinks = (changes?: object) => ({
  [`${ticketPath(KEY)}/links`]: linksAnswer(changes),
});

const settings = (showThinking?: boolean) => ({
  '/api/settings': { revision: 4, settings: { showThinking, chatName: 'GLaDOS' } },
});

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const ready = async (...given: Parameters<typeof openChat>) => {
  const opened = await openChat(...given);

  await opened.sees('Reply to Visor...');

  return opened;
};

const saying = (text: string) =>
  conversationFixture({ messages: [{ id: 'a', role: 'assistant', text }] });

test('a link in a reply opens on a click', async () => {
  chat = await ready(saying('Read [the portal spec](https://docs.example.test/portals) first.'));

  await chat.click('the portal spec');
  await chat.opened('https://docs.example.test/portals');
});

test('the keyboard picks a link, the latest first and each once', async () => {
  chat = await ready(
    saying('First https://a.example.test/one, then https://b.example.test/two_(b).'),
  );

  await chat.press('k', { ctrl: true });
  await chat.press('b');
  await chat.sees('Enter opens one');
  await chat.searchFor('two');
  await chat.enter();
  await chat.opened('https://b.example.test/two_(b)');
});

test("pull requests and tickets in a reply open in the CLI's own screens, and come back to your draft", async () => {
  const text = `Fixes [the ticket](https://aperture.example.test/browse/PROJ-1) in [the pull](${PULL}).`;

  chat = await ready(saying(text), undefined, dashboardFixture(), withJira);

  await chat.type('Half a thought');
  await chat.click('the pull');
  await chat.sees('Screen of aperture/portals#12');
  await chat.type('x');
  await chat.press('ESCAPE');
  await chat.click('the ticket');
  await chat.sees('Log of PROJ-1 in Jira');
  await chat.press('ESCAPE');
  await chat.type(' and the rest');
  await chat.sees('Half a thought and the rest');
});

test('says where the link goes when no browser opens', async () => {
  chat = await ready(saying(`See [the lab](http://${NO_BROWSER}/).`));

  await chat.click('the lab');
  await chat.sees(`No browser opened. The link is http://${NO_BROWSER}/`);
});

test('/pr and /jira show only with something to open', async () => {
  chat = await ready(
    conversationFixture({ ticket: linkedChat }),
    externalLinks({
      github: available(PULL),
      repository: available('https://github.com/aperture/portals'),
    }),
  );

  await chat.type('/pr');
  await chat.sees('Open the pull request');
  await chat.enter();
  await chat.sees('Screen of aperture/portals#12');
  await chat.press('ESCAPE');
  await chat.sees('Reply to Visor...');

  await chat.type('/j');
  await chat.sees('/j');
  expect(await chat.frame()).not.toContain('Open the Jira ticket');
});

test("/jira opens the ticket's page", async () => {
  chat = await ready(
    conversationFixture({ ticket: linkedChat }),
    externalLinks({ jira: available('https://aperture.example.test/browse/PROJ-1') }),
  );

  await chat.type('/jira');
  await chat.sees('Open the Jira ticket');
  await chat.enter();
  await chat.opened('/jira/PROJ-1');
});

test('/code opens the code view in the workspace', async () => {
  const ticket = { ...chatTicket, repository: '/work/portals', workspace: '/work/portals color' };

  chat = await ready(conversationFixture({ ticket }));

  await chat.type('/code');
  await chat.sees('Open the code view in this directory');
  await chat.enter();
  await chat.opened('/code?folder=%2Fwork%2Fportals+color');
});

test('/context shows what fills the context', async () => {
  chat = await ready(conversationFixture(), {
    '/api/tickets/chat-1/context-burden': {
      tokens: 100,
      parts: [{ label: 'Tools', tokens: 100, items: [] }],
    },
  });

  await chat.type('/context');
  await chat.sees("Show what's in the context window");
  await chat.enter();
  await chat.sees('Tools');
});

test('/thinking on its own shows thinking and keeps the other settings', async () => {
  const thought = conversationFixture({
    messages: [{ id: 't', role: 'assistant', text: '', thinking: 'The cake is a lie.' }],
  });

  chat = await ready(conversationFixture(), { ...settings(), '/api/tickets/chat-1': thought });

  await chat.type('/thinking ');
  await chat.enter();
  await chat.sees('Chats show thinking');
  expect(await chat.posted('/api/settings')).toEqual({
    revision: 4,
    settings: { showThinking: true, chatName: 'GLaDOS' },
  });
  await chat.gone('Why does login send me to a blank page?');
  await chat.sees('The cake is a lie.');
});

test('/thinking off hides it, and a level sets the level', async () => {
  chat = await ready(conversationFixture(), {
    ...settings(true),
    '/api/tickets/chat-1': conversationFixture(),
  });

  await chat.type('/thinking off');
  await chat.enter();
  await chat.sees('Chats hide thinking');
  expect(await chat.posted('/api/settings')).toEqual({
    revision: 4,
    settings: { chatName: 'GLaDOS' },
  });

  await chat.type('/thinking low');
  await chat.enter();
  expect(await chat.sent('settings')).toMatchObject({ thinkingLevel: 'low' });
});

test('/progress closes the checklist and opens it again', async () => {
  chat = await ready(
    conversationFixture({ todos: [{ id: 't1', subject: 'Bake the cake', status: 'pending' }] }),
  );

  await chat.sees('Bake the cake');
  await chat.type('/progress ');
  await chat.enter();
  await chat.gone('Bake the cake');
  await chat.type('/progress todos');
  await chat.enter();
  await chat.sees('Bake the cake');
});

test('/jira opens the ticket linked now, also right after another one was', async () => {
  let ticket = 'PROJ-1';

  chat = await ready(
    conversationFixture({ ticket: { ...linkedChat, linkedTicket: { key: ticket } } }),
    {
      [`${ticketPath(KEY)}/links`]: () =>
        linksAnswer({ jira: available(`https://aperture.example.test/browse/${ticket}`) }),
    },
  );

  await chat.type('/jira');
  await chat.sees('Open the Jira ticket');
  ticket = 'PROJ-2';
  chat.show(
    conversationFixture({
      ticket: { ...linkedChat, summary: 'Portal gun misfires', linkedTicket: { key: ticket } },
    }),
  );
  await chat.sees('Portal gun misfires');
  await chat.sees('Open the Jira ticket');
  await chat.enter();
  await chat.opened('/jira/PROJ-2');
});
