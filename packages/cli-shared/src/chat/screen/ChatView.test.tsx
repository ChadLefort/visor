import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from './chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (changes: Partial<ConversationSnapshot> = {}) => {
  chat = await openChat(conversationFixture(changes));
  await chat.sees('Fix the login redirect');

  return chat;
};

const readCall: ConversationSnapshot['messages'] = [
  { id: 'asked', role: 'user', text: 'What does the redirect do?' },
  {
    id: 'call',
    role: 'tool',
    text: '',
    toolName: 'bash',
    toolCallId: 'one',
    toolPhase: 'call',
    toolArguments: JSON.stringify({ command: 'cat src/login.ts' }),
  },
  {
    id: 'result',
    role: 'tool',
    text: 'return redirect(next)',
    toolName: 'bash',
    toolCallId: 'one',
    toolPhase: 'result',
  },
];

test('sends what is typed and shows the reply as it comes', async () => {
  const { type, enter, sent, sees, show } = await open();

  await type('Fix it');
  await sees('Fix it');
  await enter();

  expect(await sent('messages')).toMatchObject({ content: 'Fix it' });
  await sees('Reply to Visor...');

  show(
    conversationFixture({ ticket: { ...chatTicket, status: 'running' }, partial: 'Keeping the' }),
  );

  await sees('Keeping the');
  await sees('Steer or follow up...');
});

test('opens and closes a tool call by key and by click, but not by selecting its text', async () => {
  const { press, enter, click, drag, sees, gone } = await open({ messages: readCall });

  await sees('src/login.ts');
  await press('k', { ctrl: true });
  await enter();
  await sees('return redirect(next)');
  await enter();
  await gone('return redirect(next)');

  await click('cat');
  await sees('return redirect(next)');
  await drag('cat src');
  await click('cat');
  await gone('return redirect(next)');
});

test('approves a waiting stage with ctrl+y, and never with enter', async () => {
  const { press, enter, sees, sent, wasSent } = await open({
    ticket: {
      ...chatTicket,
      kind: 'coding',
      status: 'approval',
      stage: 'implement',
      stages: [{ id: 'implement', name: 'Implement' }],
    },
  });

  await sees('Implement is ready to start');
  await enter();
  await press('y', { ctrl: true });

  expect(await sent('approve')).toEqual({ stage: 'implement' });
  expect(wasSent('messages')).toBe(false);
});

test('ctrl+c stops a running turn, and clears a draft first', async () => {
  const { press, type, sees, gone, sent, wasSent } = await open({
    ticket: { ...chatTicket, status: 'running' },
  });

  await sees('Stop');
  await press('c', { ctrl: true });

  expect(await sent('stop')).toEqual({});

  await type('Wait');
  await gone('Steer or follow up...');
  expect(wasSent('messages')).toBe(false);
});
