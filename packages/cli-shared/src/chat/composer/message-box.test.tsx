import { afterEach, expect, test } from 'bun:test';

import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';

import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (changes: Partial<ConversationSnapshot> = {}, vim = true) => {
  chat = await openChat(conversationFixture(changes), undefined, {
    ...dashboardFixture(),
    vim,
  });
  await chat.sees('Fix the login redirect');

  return chat;
};

test('without Vim keys, esc leaves the message box and the leader key still works', async () => {
  const { press, sees, type, frame } = await open({}, false);

  await type('Half a thought');
  await sees('esc Conversation');
  expect(await frame()).not.toContain('INSERT');
  await press('ESCAPE');
  await sees('space Keys');
  await press(' ');
  await sees('Go to...');
  await press('i');
  await sees('enter Send');
  await type(' more');
  await sees('Half a thought more');
});

test('/vim turns Vim keys on for this box and in the settings', async () => {
  const { sees, type, enter, posted } = await open({}, false);

  await type('/vim');
  await enter();
  await sees('INSERT');
  expect(await posted('/api/vim')).toEqual({ enabled: true });
});

test('the send button stops a reply while the box is empty, and sends once something is typed', async () => {
  const { click, sent, type, sees, wasSent } = await open({
    ticket: { ...chatTicket, status: 'running' },
  });

  await click(icons.stop);
  expect(await sent('stop')).toEqual({});
  await type('Wait for me');
  await sees('Wait for me');
  await click(icons.send);
  expect(await sent('messages')).toMatchObject({ content: 'Wait for me' });
  expect(wasSent('withdraw')).toBe(false);
});

test('refuses a paste that no message could hold, and undoes with ctrl+z', async () => {
  const { paste, press, sees, gone } = await open();

  await paste('Fits well');
  await sees('Fits well');
  await paste('x'.repeat(MAX_MESSAGE_LENGTH));
  await sees('A message holds up to 20,000 characters.');
  await sees('Fits well');
  await press('z', { ctrl: true });
  await gone('Fits well');
});
