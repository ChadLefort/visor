import { afterEach, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { API_PATHS } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { MAX_FILE_CONTEXT_BYTES } from '@visor/shared/code/file-mentions';

import { fixtureBackend } from '../backend/backend.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { askChat } from './ask-chat';
import type { ChatRequest } from './ask-chat';
import { waitForReply } from './reply';

const CHAT = ticketPath(chatTicket.key);
const EVENTS = `${CHAT}/events`;
const UPLOAD = { id: 'a'.repeat(32), name: 'notes.txt', size: 5, path: '/visor/uploads/notes.txt' };

const model = (provider: string, id: string, name: string) => ({
  provider,
  id,
  name,
  contextWindow: 1_000_000,
  thinkingLevels: ['low', 'high'],
});

const CATALOG = {
  models: [
    model('openrouter', 'claude-opus-5-6', 'Claude Opus 5.6'),
    model('anthropic', 'claude-opus-5-6', 'Claude Opus 5.6'),
  ],
  runnable: ['anthropic/claude-opus-5-6'],
  workspace: { path: null, branch: null },
};

const DEFAULTS = {
  settings: { provider: 'anthropic', modelId: 'claude-sonnet-5-6', thinkingLevel: 'low' },
};

let backends: ReturnType<typeof fixtureBackend>[] = [];
let outside = '';
let folder = '';

beforeAll(async () => {
  outside = await realpath(await mkdtemp(join(tmpdir(), 'visor-ask-')));
  folder = join(outside, 'site');
  await mkdir(join(folder, 'src'), { recursive: true });
  await writeFile(join(folder, 'src', 'login.ts'), 'export {};');
  await writeFile(join(folder, 'long.log'), 'a'.repeat(MAX_FILE_CONTEXT_BYTES + 1));
  await writeFile(join(folder, 'spec.pdf'), new Uint8Array([37, 80, 68, 70, 0, 255]));
  await writeFile(join(outside, 'notes.txt'), 'Notes');
});

afterEach(async () => {
  for (const backend of backends) await backend.close();

  backends = [];
});

const open = (answers: Record<string, unknown> = {}) => {
  const backend = fixtureBackend({
    [API_PATHS.chats]: { key: chatTicket.key },
    [API_PATHS.uploads]: UPLOAD,
    [API_PATHS.availableModels]: CATALOG,
    [API_PATHS.chatAgent]: DEFAULTS,
    [CHAT]: conversationFixture(),
    ...answers,
  });

  backends.push(backend);

  const ask = (words: string[], request: Partial<ChatRequest> = {}, piped = '') =>
    askChat(
      backend.chats,
      { folder, repository: folder, name: 'site' },
      { typed: { words, piped }, latest: false, ...request },
    );

  return { ...backend, ask };
};

const started = ({ sent }: ReturnType<typeof open>) =>
  sent.find(({ path }) => path === API_PATHS.chats)?.body;

test('@path names a file in the folder, uploads one from elsewhere and leaves other mentions', async () => {
  const backend = open();

  await backend.ask([
    `@${join(folder, 'src', 'login.ts')}`,
    `@${join(outside, 'notes.txt')}`,
    'compare',
    '@opus',
  ]);

  expect(started(backend)).toMatchObject({
    content: `@src/login.ts compare @opus\n\n📎 notes.txt (5 B) ${UPLOAD.path}`,
    fileMentions: [{ folder, path: 'src/login.ts' }],
    folder,
  });
});

test('a file in the folder that a message cannot hold goes by its path', async () => {
  const backend = open();

  await backend.ask([
    `@${join(folder, 'long.log')}`,
    `@${join(folder, 'spec.pdf')}`,
    `@${join(folder, 'src', 'login.ts')}`,
    `@${join(folder, 'src', 'login.ts')}`,
  ]);

  expect(started(backend)).toMatchObject({
    content: '@long.log @spec.pdf @src/login.ts @src/login.ts',
    fileMentions: [{ folder, path: 'src/login.ts' }],
  });
  expect(backend.sent).toHaveLength(1);
});

test('piped text is a file beside a message, and the message when there is none', async () => {
  const beside = open();
  const alone = open();
  const long = open();
  const diff = '+'.repeat(MAX_MESSAGE_LENGTH + 1);

  await beside.ask(['Review', 'this'], {}, '+ Ask @mac-mini\n');
  await alone.ask([], {}, 'Fix the login\n');
  await long.ask([], {}, diff);

  expect(started(beside)).toMatchObject({ content: expect.stringMatching(/^Review this\n\n📎 /) });
  expect(beside.sent).toContainEqual({
    path: API_PATHS.uploads,
    body: { name: 'piped.txt', text: '+ Ask @mac-mini\n' },
  });
  expect(started(alone)).toMatchObject({ content: 'Fix the login' });
  expect(started(long)).toMatchObject({ content: expect.stringMatching(/^📎 /) });
});

test('nothing starts for a message, name or key that cannot work', async () => {
  const backend = open();
  const words = ['Hi'];

  await expect(backend.ask(['a'.repeat(MAX_MESSAGE_LENGTH + 1)])).rejects.toThrow('20,000');
  await expect(backend.ask(words, { name: ' ' })).rejects.toThrow('Name the chat');
  await expect(backend.ask(words, { name: 'a'.repeat(121) })).rejects.toThrow('Name the chat');
  await expect(backend.ask(words, { session: '', latest: true })).rejects.toThrow('--session');
  expect(backend.sent).toEqual([]);
});

test('a new chat gets its name with its first message', async () => {
  const backend = open();

  await backend.ask(['Hi'], { name: ' Login ' });

  expect(backend.sent).toHaveLength(1);
  expect(started(backend)).toMatchObject({ content: 'Hi', title: 'Login' });
});

test('--model picks one that is signed in, at a level it has', async () => {
  const backend = open();

  await backend.ask(['Hi'], { model: 'opus:high' });

  expect(started(backend)).toMatchObject({
    agent: { provider: 'anthropic', modelId: 'claude-opus-5-6', thinkingLevel: 'high' },
  });

  await expect(backend.ask(['Hi'], { model: 'opus', thinking: 'max' })).rejects.toThrow(
    'Pick low, high',
  );
  await expect(backend.ask(['Hi'], { model: 'gemini' })).rejects.toThrow('matches "gemini"');
});

test('a chat that does not exist is named in the error', async () => {
  const backend = open({ [CHAT]: Response.json({ error: 'Not found.' }, { status: 404 }) });

  await expect(backend.ask(['Hi'], { session: chatTicket.key })).rejects.toThrow(chatTicket.key);
});

test('a stopped VM starts again for a message to its chat', async () => {
  let stopped = true;

  const backend = open({
    [CHAT]: () =>
      stopped
        ? Response.json({ error: 'Its VM is stopped.', code: 'vm-stopped' }, { status: 503 })
        : conversationFixture(),
    [`${CHAT}/start-again`]: () => {
      stopped = false;

      return { ok: true };
    },
  });

  await backend.ask(['Hi'], { session: chatTicket.key });

  expect(backend.sent.map(({ path }) => path)).toEqual([`${CHAT}/start-again`, `${CHAT}/messages`]);
});

const said = (...texts: string[]): ConversationSnapshot['messages'] =>
  texts.map((text, index) => ({
    id: `m${index}`,
    role: index % 2 ? 'assistant' : 'user',
    text,
  }));

const RUN = { id: 'run-2', at: chatTicket.createdAt };

const answered = (...texts: string[]) =>
  conversationFixture({ ticket: { ...chatTicket, completion: RUN }, messages: said(...texts) });

const waiting = (
  { chats, reopened }: Pick<ReturnType<typeof open>, 'chats' | 'reopened'>,
  after?: string,
) => {
  const connected = reopened(EVENTS);
  const troubles: string[] = [];

  const reply = waitForReply(chats, { key: chatTicket.key, after }, (error) => {
    troubles.push(error);
  });

  return { connected, reply, troubles };
};

test('waits for the new reply, not the one that was already there', async () => {
  const backend = open({ [CHAT]: answered('Hi', 'Old answer') });
  const { after } = await backend.ask(['Again'], { session: chatTicket.key });
  const { connected, reply } = waiting(backend, after);

  await connected;
  backend.show(EVENTS, answered('Hi', 'Old answer'));
  backend.show(
    EVENTS,
    conversationFixture({
      ticket: { ...chatTicket, status: 'running' },
      messages: said('Hi', 'Old answer', 'Again', 'Looking'),
    }),
  );
  backend.show(EVENTS, answered('Hi', 'Old answer', 'Again', 'New answer'));
  expect(await reply).toEqual({ text: 'New answer', problem: undefined });
});

test.each(['completed', 'approval'] as const)(
  'waits for the reply of a ticket that stays %s while it answers',
  async (status) => {
    const backend = open();
    const { connected, reply } = waiting(backend, 'm1');
    const ticket = { ...chatTicket, kind: 'coding' as const, status };

    await connected;
    backend.show(
      EVENTS,
      conversationFixture({
        ticket,
        messages: said('Hi', 'Old answer', 'Again'),
        responseActivity: { id: 'run-2' },
      }),
    );
    backend.show(
      EVENTS,
      conversationFixture({ ticket, messages: said('Hi', 'Old answer', 'Again', 'New answer') }),
    );
    expect(await reply).toEqual({ text: 'New answer', problem: undefined });
  },
);

const ended = (ticket: Partial<ConversationSnapshot['ticket']>, ...texts: string[]) =>
  conversationFixture({
    ticket: { ...chatTicket, ended: RUN, ...ticket },
    messages: said(...texts),
  });

test.each([
  [
    'failed before it wrote anything',
    ended({ failure: { message: 'Out of credits', at: RUN.at } }, 'Hi'),
    { problem: 'Out of credits' },
  ],
  ['was stopped', ended({}, 'Hi', 'Looking'), { text: 'Looking', problem: 'It was stopped.' }],
  [
    'is blocked',
    ended({ kind: 'coding', status: 'blocked', blocker: 'No access.' }, 'Hi', 'Looking'),
    { text: 'Looking', problem: 'No access.' },
  ],
  [
    'ended without a reply',
    ended({ completion: RUN }, 'Hi'),
    { problem: 'The model ended without writing a reply.' },
  ],
])('says why there is no reply when the chat %s', async (_, snapshot, reply) => {
  const { chats, show } = open();

  show(EVENTS, snapshot);

  expect(await waitForReply(chats, { key: chatTicket.key }, () => {})).toEqual(reply);
});

test('a failure ends the wait while the message is still queued', async () => {
  const { chats, show } = open();

  show(EVENTS, ended({ failure: { message: 'Out of credits', at: RUN.at } }, 'Hi'));

  expect(await waitForReply(chats, { key: chatTicket.key, after: 'm0' }, () => {})).toEqual({
    problem: 'Out of credits',
  });
});

test('stops waiting for a chat that is gone, or whose VM stopped or never started', async () => {
  const gone = open();
  const stopped = open();
  const starting = { message: 'Hi', error: 'No space left.' };

  const unstarted = open({
    [API_PATHS.dashboard]: dashboardFixture({ chats: [{ ...chatTicket, starting }] }),
  });

  gone.refuse(EVENTS, 'Not found.', 'not-found');
  stopped.refuse(EVENTS, 'Its VM is stopped.', 'vm-stopped');
  unstarted.refuse(EVENTS, 'No space left.', 'unavailable');

  const wait = ({ chats }: typeof gone) => waitForReply(chats, { key: chatTicket.key }, () => {});

  await expect(wait(gone)).rejects.toThrow(`no chat ${chatTicket.key}`);
  expect(await wait(stopped)).toEqual({ problem: 'Its VM is stopped.' });
  expect(await wait(unstarted)).toEqual({ problem: 'No space left.' });
});

test('keeps waiting, and quietly, while a VM starts', async () => {
  const asked = Promise.withResolvers<void>();

  const backend = open({
    [API_PATHS.dashboard]: () => {
      asked.resolve();

      return dashboardFixture({ chats: [{ ...chatTicket, starting: { message: 'Hi' } }] });
    },
  });

  backend.refuse(EVENTS, 'This chat starts once its VM is ready.', 'unavailable');
  backend.show(EVENTS, answered('Hi', 'Hello'));

  const { reply, troubles } = waiting(backend);

  await asked.promise;
  backend.allow(EVENTS);

  expect(await reply).toEqual({ text: 'Hello', problem: undefined });
  expect(troubles).toEqual([]);
});
