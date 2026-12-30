import { expect, test } from 'bun:test';

import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import * as z from 'zod/mini';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

const SentSchema = z.object({ requestId: z.string() });

const open = async (changes: Partial<ConversationSnapshot> = {}, vim = true) => {
  const chat = await openChat(conversationFixture(changes), undefined, {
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
  const { sees, type, enter, posted, showDashboard } = await open({}, false);

  await type('/vim');
  await enter();
  expect(await posted('/api/vim')).toEqual({ enabled: true });
  showDashboard({ ...dashboardFixture(), vim: true });
  await sees('INSERT');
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

test('a second esc goes to the conversation and leaves the reply running', async () => {
  const { press, sees, sent, type, wasSent } = await open({
    ticket: { ...chatTicket, status: 'running' },
  });

  await type('Half a thought');
  await press('ESCAPE');
  await sees('NORMAL');
  await press('ESCAPE');
  await sees('j/k Move');
  await press('i');
  await sees('INSERT');
  await type(' more');
  await press('RETURN');
  expect(await sent('messages')).toMatchObject({ content: 'Half a thought more' });
  expect(wasSent('stop')).toBe(false);
});

test('sends an unchanged message again under the same id, and a changed one under a new id', async () => {
  const { enter, refuse, allow, sees, sentAll, type, gone } = await open();

  refuse('messages', 'Visor is busy.');
  await type('Deploy it');
  await enter();
  await sentAll('messages', 1);
  await sees('Deploy it');
  await enter();
  await sentAll('messages', 2);
  await sees('Deploy it');
  await type(' now');
  await sees('Deploy it now');
  allow('messages');
  await enter();
  await sentAll('messages', 3);
  await gone('Deploy it now');
  await type('Deploy it now');
  await enter();

  const ids = (await sentAll('messages', 4)).map((body) => z.parse(SentSchema, body).requestId);

  expect(ids[1]).toBe(ids[0]);
  expect(new Set(ids).size).toBe(3);
});

test('keeps the cursor in place when a stashed draft comes back below', async () => {
  const { enter, gone, press, sees, sent, type } = await open();

  await type('For later');
  await press('s', { meta: true });
  await gone('For later');
  await type('First');
  await enter();
  await type('second ');
  await sent('messages');
  await sees('For later');
  await type('thought');
  await sees('second thought');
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

test("Vim's e stops on the last letter of a word, and w on the next one", async () => {
  const { press, sees, type } = await open();

  await type('one two three');
  await press('ESCAPE');
  await sees('NORMAL');
  await press('0');
  await press('e');
  await press('x');
  await sees('on two three');
  await press('0');
  await press('w');
  await press('e');
  await press('x');
  await sees('on tw three');
});
