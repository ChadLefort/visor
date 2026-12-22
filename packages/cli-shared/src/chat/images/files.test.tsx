import { afterEach, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { withFiles } from '@visor/shared/composer/uploads';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

const ID = 'a'.repeat(32);
const NOTES = { id: ID, name: 'notes.txt', size: 5, path: `/visor/uploads/${ID}/notes.txt` };
const LOGIN = [{ folder: '/work/app', path: 'src/login.ts' }];
const REMOVE = `/api/uploads/${ID}/remove`;

const ANSWERS = {
  '/api/uploads': NOTES,
  '/api/chats': { key: chatTicket.key },
  '/api/capabilities': { skills: [{ name: 'unslop', description: 'Plain words' }] },
  '/api/code/search': { mode: 'files', files: [{ path: 'src/login.ts' }], total: 1 },
};

let folder = '';
let chats: Awaited<ReturnType<typeof openChat>>[] = [];

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-files-'));
  await writeFile(join(folder, 'notes.txt'), 'Notes');
});

afterEach(async () => {
  for (const chat of chats) await chat.close();

  chats = [];
});

const open = async (
  changes: Partial<ConversationSnapshot> = {},
  answers: Record<string, unknown> = {},
) => {
  const chat = await openChat(
    conversationFixture({ ticket: { ...chatTicket, workspace: '/work/app' }, ...changes }),
    { ...ANSWERS, ...answers },
  );

  chats.push(chat);
  await chat.sees('Fix the login redirect');

  return chat;
};

test('sends a dropped file with the message, and again under the same id once refused', async () => {
  const { allow, enter, gone, paste, posted, refuse, sees, sentAll, type } = await open();

  refuse('messages', 'Visor is busy.');
  await paste(join(folder, 'notes.txt'));
  await sees('notes.txt  5 B');
  expect(await posted('/api/uploads')).toEqual({ name: 'notes.txt', text: 'Notes' });
  await type('Read this');
  await enter();
  await sentAll('messages', 1);
  await sees('Read this');
  await sees('notes.txt  5 B');
  allow('messages');
  await enter();

  const [first, second] = await sentAll('messages', 2);

  expect(second).toEqual(first);
  expect(second).toMatchObject({ content: withFiles('Read this', [NOTES]) });
  await gone('notes.txt');
});

test('waits for a file on its way before it sends', async () => {
  const upload = Promise.withResolvers<typeof NOTES>();

  const { enter, paste, sees, sentAll, type } = await open(
    {},
    { '/api/uploads': () => upload.promise },
  );

  await paste(join(folder, 'notes.txt'));
  await sees('notes.txt');
  await type('Read');
  await enter();
  await type(' this');
  await sees('Read this');
  upload.resolve(NOTES);
  await sees('5 B');
  await enter();
  expect(await sentAll('messages', 1)).toMatchObject([
    { content: withFiles('Read this', [NOTES]) },
  ]);
});

test('takes a file off the server when it comes off the message', async () => {
  const { click, enter, gone, paste, postedAll, press, sees, type } = await open();

  await type(`/attach ${join(folder, 'notes.txt')}`);
  await enter();
  await sees('notes.txt  5 B');
  await click('×');
  await gone('notes.txt');
  await postedAll(REMOVE, 1);

  await paste(join(folder, 'notes.txt'));
  await sees('Remove file');
  await press('BACKSPACE');
  await gone('notes.txt');
  await postedAll(REMOVE, 2);

  await paste(join(folder, 'notes.txt'));
  await sees('notes.txt  5 B');
  await press('c', { ctrl: true });
  await gone('notes.txt');
  await postedAll(REMOVE, 3);
});

test('starts a new chat and a side chat with their files', async () => {
  const { enter, paste, posted, postedAll, sees, type } = await open();

  await paste(join(folder, 'notes.txt'));
  await sees('5 B');
  await type('/btw What is this?');
  await enter();
  expect(await posted('/api/chats')).toMatchObject({
    sideOf: chatTicket.key,
    content: withFiles('What is this?', [NOTES]),
  });

  await sees('Reply to Visor...');
  await type('/new');
  await enter();
  await sees('What should change in');
  await paste(join(folder, 'notes.txt'));
  await sees('5 B');
  await enter();

  const [, started] = await postedAll('/api/chats', 2);

  expect(started).toMatchObject({ content: withFiles('', [NOTES]) });
});

test('a skill takes the files you picked, in a chat and in a new one', async () => {
  const { enter, gone, posted, sees, sent, type } = await open();

  const ask = async () => {
    await type('/skill:unslop read @login');
    await sees('src/login.ts');
    await enter();
    await gone('Files');
    await enter();
  };

  await ask();
  expect(await sent('messages')).toMatchObject({
    content: '/skill:unslop read @src/login.ts',
    fileMentions: LOGIN,
  });

  await sees('Reply to Visor...');
  await type('/new');
  await enter();
  await sees('What should change in');
  await ask();
  expect(await posted('/api/chats')).toMatchObject({
    content: '/skill:unslop read @src/login.ts',
    fileMentions: [{ path: 'src/login.ts' }],
  });
});

test('shows a sent file as a row that opens in the browser', async () => {
  const { enter, frame, opened, press, sees } = await open({
    messages: [{ id: '1', role: 'user', text: withFiles('Read this', [NOTES]) }],
  });

  await sees('notes.txt  5 B');
  expect(await frame()).not.toContain('/visor/uploads');
  await press('k', { ctrl: true });
  await sees('Open file');
  await enter();
  await opened(`/api/uploads/${ID}`);
});

test('keeps files with the draft, and pastes a folder as text', async () => {
  const first = await open();

  await first.paste(join(folder, 'notes.txt'));
  await first.sees('5 B');
  await first.leave();

  const second = await open();

  await second.sees('notes.txt  5 B');
  await second.paste('/usr');
  await second.sees('/usr');
  expect(await second.frame()).toContain('notes.txt  5 B');
});

test('stops at the number of files a message holds, and says what the server refused', async () => {
  let saved = 0;

  const { frame, paste, refusePath, sees } = await open(
    {},
    {
      '/api/uploads': () => {
        saved += 1;

        return { ...NOTES, id: String(saved).padStart(32, '0') };
      },
    },
  );

  refusePath('/api/uploads', 'That file is empty.');
  await paste(join(folder, 'notes.txt'));
  await sees('That file is empty.');
  chats[0]?.allowPath('/api/uploads');
  await paste(Array.from({ length: 11 }, () => join(folder, 'notes.txt')).join(' '));
  await sees('Attach up to 10 files.');
  expect((await frame()).split('5 B')).toHaveLength(11);
});
