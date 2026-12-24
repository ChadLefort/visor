import { afterEach, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { withFiles } from '@visor/shared/composer/uploads';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

const ID = 'a'.repeat(32);
const NOTES = { id: ID, name: 'notes.txt', size: 5, path: `/visor/uploads/${ID}/notes.txt` };
const LOGIN = [{ folder: '/work/app', path: 'src/login.ts' }];

const uploads = () => {
  let saved = 0;

  return () => {
    saved += 1;

    return { ...NOTES, id: String(saved).padStart(32, '0'), size: 4 + saved };
  };
};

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
  await writeFile(join(folder, '.env'), 'TOKEN=secret');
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

const attachNotes = async ({ paste, press, sees }: Awaited<ReturnType<typeof open>>) => {
  await paste(join(folder, 'notes.txt'));
  await sees('ctrl+s Attach file');
  await press('s', { ctrl: true });
};

test('sends a dropped file with the message, and again under the same id once refused', async () => {
  const chat = await open();
  const { allow, enter, gone, posted, refuse, sees, sentAll, type } = chat;

  refuse('messages', 'Visor is busy.');
  await attachNotes(chat);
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

  const chat = await open({}, { '/api/uploads': () => upload.promise });

  const { enter, sees, sentAll, type } = chat;

  await attachNotes(chat);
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
  const chat = await open();
  const { click, enter, gone, postedAll, press, sees, type } = chat;

  await type(`/attach ${join(folder, 'notes.txt')}`);
  await enter();
  await sees('notes.txt  5 B');
  await click('×');
  await gone('notes.txt');
  await postedAll(REMOVE, 1);

  await attachNotes(chat);
  await sees('Remove file');
  await press('BACKSPACE');
  await gone('notes.txt');
  await postedAll(REMOVE, 2);

  await attachNotes(chat);
  await sees('notes.txt  5 B');
  await press('c', { ctrl: true });
  await gone('notes.txt');
  await postedAll(REMOVE, 3);
});

test('starts a new chat and a side chat with their files', async () => {
  const chat = await open();
  const { enter, posted, postedAll, sees, type } = chat;

  await attachNotes(chat);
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
  await attachNotes(chat);
  await sees('5 B');
  await enter();

  const [, started] = await postedAll('/api/chats', 2);

  expect(started).toMatchObject({ content: withFiles('', [NOTES]) });
});

test('a skill takes the files you picked, in a chat and in a new one', async () => {
  const chat = await open();
  const { enter, gone, posted, sees, sent, type } = chat;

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
  const chat = await open({
    messages: [{ id: '1', role: 'user', text: withFiles('Read this', [NOTES]) }],
  });

  const { enter, frame, opened, press, sees } = chat;

  await sees('notes.txt  5 B');
  expect(await frame()).not.toContain('/visor/uploads');
  await press('k', { ctrl: true });
  await sees('Open file');
  await enter();
  await opened(`/api/uploads/${ID}`);
});

test('keeps files with the draft, and pastes a folder as text', async () => {
  const first = await open();

  await attachNotes(first);
  await first.sees('5 B');
  await first.leave();

  const second = await open();

  await second.sees('notes.txt  5 B');
  await second.paste('/usr');
  await second.sees('/usr');
  expect(await second.frame()).toContain('notes.txt  5 B');
});

test('stops at the number of files a message holds, and says what the server refused', async () => {
  const chat = await open({}, { '/api/uploads': uploads() });

  const { enter, frame, press, refusePath, sees, sent } = chat;

  refusePath('/api/uploads', 'That file is empty.');
  await attachNotes(chat);
  await sees('That file is empty.');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: join(folder, 'notes.txt') });
  chats[0]?.allowPath('/api/uploads');
  await chat.paste(Array.from({ length: 11 }, () => join(folder, 'notes.txt')).join(' '));
  await sees('ctrl+s Attach 11 files');
  await press('s', { ctrl: true });
  await sees('Attach up to 10 files.');
  expect((await frame()).match(/notes\.txt {2}\d+ B ×/g)).toHaveLength(10);
});

test('sends a pasted path as text, and never the file behind it', async () => {
  const { enter, paste, sees, sent, type, wasPosted } = await open();
  const path = join(folder, '.env');

  await paste(path);
  await sees('ctrl+s Attach file');
  await type(' is missing a key');
  await sees('missing a key');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: `${path} is missing a key` });
  expect(wasPosted('/api/uploads')).toBe(false);
});

test('swaps a pasted path for its file by key or click, until its text changes', async () => {
  const { click, enter, gone, paste, press, sees, sent, type, wasPosted } = await open(
    {},
    { '/api/uploads': uploads() },
  );

  const path = join(folder, 'notes.txt');

  await type('Read ');
  await paste(path);
  await sees('Attach file');
  await type('x');
  await gone('Attach file');
  await press('s', { ctrl: true });
  await press('BACKSPACE');
  await sees('Attach file');
  expect(wasPosted('/api/uploads')).toBe(false);
  await press('ESCAPE');
  await sees('NORMAL');
  await sees('Attach file');
  await press('s', { ctrl: true });
  await sees('notes.txt  5 B');
  await gone('Attach file');
  await press('i');
  await sees('INSERT');
  await paste(path);
  await click('Attach file');
  await sees('notes.txt  6 B');
  await enter();
  expect(await sent('messages')).toMatchObject({
    content: withFiles('Read', [NOTES, { ...NOTES, size: 6 }]),
  });
});

test('keeps what you type while a file you named fails to attach', async () => {
  const upload = Promise.withResolvers<Response>();

  const { enter, gone, sees, sent, type } = await open(
    {},
    { '/api/uploads': () => upload.promise },
  );

  await type(`/attach ${join(folder, 'notes.txt')}`);
  await enter();
  await gone('/attach');
  await sees('notes.txt');
  await type('Something new');
  await sees('Something new');
  upload.resolve(Response.json({ error: 'That file is too big.' }, { status: 413 }));
  await sees('That file is too big.');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: 'Something new' });
});

test('drops a file on its way when you clear the message', async () => {
  const upload = Promise.withResolvers<typeof NOTES>();
  const chat = await open({}, { '/api/uploads': () => upload.promise });
  const { enter, gone, posted, press, sees, sent, type } = chat;

  await attachNotes(chat);
  await sees('Remove file');
  await posted('/api/uploads');
  await press('c', { ctrl: true });
  await gone('notes.txt');
  upload.resolve(NOTES);
  await posted(REMOVE);
  await type('Next');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: 'Next' });
});

test('a file on its way is set aside with the message, and comes back with it', async () => {
  const upload = Promise.withResolvers<typeof NOTES>();
  const chat = await open({}, { '/api/uploads': () => upload.promise });
  const { enter, gone, posted, press, sees, sentAll, type } = chat;

  await attachNotes(chat);
  await posted('/api/uploads');
  await type('Read this');
  await press('s', { meta: true });
  await gone('notes.txt');
  upload.resolve(NOTES);
  await type('First this');
  await enter();
  await sees('notes.txt  5 B');
  await enter();
  expect(await sentAll('messages', 2)).toMatchObject([
    { content: 'First this' },
    { content: withFiles('Read this', [NOTES]) },
  ]);
});

test('a new chat too long with its files says so, and keeps the text and the files', async () => {
  const chat = await open();
  const { click, enter, gone, posted, sees, type, wasPosted } = chat;
  const long = `${'x'.repeat(MAX_MESSAGE_LENGTH - 10)} the end`;

  await type('/new');
  await enter();
  await sees('What should change in');
  await attachNotes(chat);
  await sees('notes.txt  5 B');
  await chat.paste(long);
  await sees('the end');
  await enter();
  await sees('too much for one message');
  expect(wasPosted('/api/chats')).toBe(false);
  await click('×');
  await gone('notes.txt');
  await enter();
  expect(await posted('/api/chats')).toMatchObject({ content: long });
});
