import { afterEach, expect, test } from 'bun:test';

import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openDiffChat } from '../review/diff-chat.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (changes: Partial<ConversationSnapshot> = {}) => {
  chat = await openChat(conversationFixture(changes));
  await chat.sees('Reply to Visor...');

  return chat;
};

const MEMBER: StageAgentProgress = {
  id: 'a1',
  role: 'reviewer',
  assignment: 'Check the fix',
  council: 'run',
  agentName: 'tester',
  status: 'running',
  statusLabel: 'Working',
};

const openMember = async () => {
  const opened = await open({
    council: {
      runs: [
        {
          id: 'run',
          council: 'review',
          request: 'Check the fix',
          mode: 'review',
          phase: 'workers',
          members: [
            {
              role: 'worker',
              number: 1,
              slot: 'w1',
              state: 'running',
              agent: 'a1',
              agentName: 'tester',
            },
          ],
          reviews: [],
          startedAt: 0,
        },
      ],
    },
    agents: [MEMBER],
  });

  await opened.sees('Council: review');
  await opened.press('k', { ctrl: true });
  await opened.press('j');
  await opened.enter();
  await opened.sees('Worker 1, tester');
  await opened.sees('q Back');

  return opened;
};

const WAITING = conversationFixture({
  ticket: { ...chatTicket, status: 'running' },
  pending: [{ id: '1', text: 'Run the tests', images: 0, mode: 'steer' }],
});

const focusWaiting = async ({ press, sees }: Awaited<ReturnType<typeof openChat>>) => {
  await press('k', { ctrl: true });
  await press('j');
  await sees('enter Send now');
};

test('typing goes to the message box after a diff whose details have no room', async () => {
  chat = await openDiffChat({
    ticket: {
      agentComments: [
        {
          id: 'c-1',
          path: 'src/login.ts',
          line: 2,
          endLine: 2,
          text: 'Shorter?',
          at: '2026-12-20T10:00:00.000Z',
        },
      ],
    },
  });

  const { click, press, sees, type } = chat;

  await click('src/login.ts:2');
  await sees('Shorter?');
  await press('q');
  await sees('enter Send');
  await type('Looks good');
  await sees('Looks good');
});

test('typing goes to the message box once the focused details lose their room', async () => {
  const linkedTickets = [{ key: 'PROJ-1' }, { key: 'PROJ-2' }];

  const { press, resize, rightClick, sees, type } = await open({
    ticket: { ...chatTicket, linkedTickets },
  });

  await resize(120);
  await rightClick('PROJ-2');
  await sees('j/k Move');
  await resize(90);
  await sees('enter Send');
  await press('h');
  await type('ello');
  await sees('hello');
});

test('Space i leaves a council member to write to the chat', async () => {
  const { gone, press, sees, type } = await openMember();

  await press(' ');
  await sees('Subagents and runs');
  await press('i');
  await gone('Worker 1, tester');
  await type('Thanks');
  await sees('Thanks');
});

test('i in the details leaves a council member to write to the chat', async () => {
  const { gone, press, sees, type } = await openMember();

  await press('TAB');
  await gone('q Back');
  await press('i');
  await gone('Worker 1, tester');
  await type('Thanks');
  await sees('Thanks');
});

test('an editor opened over a council member gives its keys back', async () => {
  const { click, gone, press, sees } = await openMember();

  await press(' ');
  await press('w');
  await click('Add a todo...');
  await sees('What needs doing?');
  await press('c', { ctrl: true });
  await gone('What needs doing?');
  await press('ESCAPE');
  await press('ESCAPE');
  await gone('Your tickets and todos');
  await sees('q Back');
  await press('q');
  await gone('Worker 1, tester');
});

test('a list that empties behind a pop-up leaves you in the message box', async () => {
  chat = await openChat(WAITING);

  const { gone, press, sees, show, type } = chat;

  await sees('Run the tests');
  await focusWaiting(chat);
  await press('p', { ctrl: true });
  await sees('Switch chats');
  show(conversationFixture());
  await gone('Run the tests');
  await press('ESCAPE');
  await press('ESCAPE');
  await gone('Switch chats');
  await sees('enter Send');
  await type('Next');
  await sees('Next');
});

test('enter meant for a waiting message that just left does not send your draft', async () => {
  chat = await openChat(WAITING);

  const { enter, gone, press, sees, show, type, wasSent } = chat;

  await sees('Run the tests');
  await type('Half a thought');
  await sees('Half a thought');
  await focusWaiting(chat);
  show(conversationFixture());
  await gone('Run the tests');
  await enter();
  await press('i');
  await sees('enter Send');
  await type(' and the rest');
  await sees('Half a thought and the rest');
  expect(wasSent('messages')).toBe(false);
});

test('enter meant for a waiting message that just left does not allow a command', async () => {
  chat = await openChat(WAITING);

  const { enter, gone, press, sees, sentAll, show } = chat;

  await sees('Run the tests');
  await focusWaiting(chat);
  show(
    conversationFixture({
      permission: {
        id: 'rm',
        title: 'Run rm -rf dist?',
        options: [{ id: 'allow', label: 'Allow' }],
      },
    }),
  );
  await sees('Run rm -rf dist?');
  await gone('Run the tests');
  await enter();
  await press('i');
  await sees('enter Answer');
  await press('2');
  expect(await sentAll('permission', 1)).toEqual([{ id: 'rm' }]);
});

test('a new chat has nothing above its message box, so the keys stay there', async () => {
  chat = await openChat(conversationFixture());

  const { frame, press, sees, type } = chat;

  await sees('Reply to Visor...');
  await press('k', { ctrl: true });
  await press(' ');
  await sees('New chat');
  await press('n');
  await sees('enter Start');
  await press('k', { ctrl: true });
  await type('Look');
  await sees('Look');
  expect(await frame()).toContain('enter Start');
});

test('Vim keys stay in normal mode on a new chat when there is nowhere to go', async () => {
  chat = await openChat(conversationFixture());

  const { frame, press, sees, type } = chat;

  await sees('Reply to Visor...');
  await press('ESCAPE');
  await press(' ');
  await sees('New chat');
  await press('n');
  await sees('enter Start');
  await press('ESCAPE');
  await sees('NORMAL');
  await press('ESCAPE');
  await press('k', { ctrl: true });
  await press('i');
  await type('Look');
  await sees('Look');
  expect(await frame()).not.toContain('iLook');
});
