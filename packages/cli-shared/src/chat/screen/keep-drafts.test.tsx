import { afterEach, expect, test } from 'bun:test';
import { readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';

import { conversationFixture } from '../backend/conversation.fixture';
import { openChat } from './chat-driver.fixture';

const FOLDER = sharedStatePath('chat-drafts');

let chats: Awaited<ReturnType<typeof openChat>>[] = [];

afterEach(async () => {
  for (const chat of chats) await chat.close();

  chats = [];
});

const open = async () => {
  const chat = await openChat(conversationFixture());

  chats.push(chat);
  await chat.sees('Fix the login redirect');

  return chat;
};

test('brings back what was typed and stashed, in files only the owner can read', async () => {
  const first = await open();

  await first.type('Put aside');
  await first.press('s', { meta: true });
  await first.gone('Put aside');
  await first.type('Half a thought');
  await first.sees('Half a thought');
  await first.leave();

  const [name = ''] = await readdir(FOLDER);

  expect((await stat(FOLDER)).mode & 0o777).toBe(0o700);
  expect((await stat(join(FOLDER, name))).mode & 0o777).toBe(0o600);

  const second = await open();

  await second.sees('Half a thought');
  await second.press('s', { meta: true });
  await second.sees('Put aside');
});

test('forgets a draft once it is sent', async () => {
  const first = await open();

  await first.type('Run the tests');
  await first.enter();
  await first.sent('messages');
  await first.gone('Run the tests');
  await first.leave();
  expect(await readdir(FOLDER)).toEqual([]);
});

test('leaves the drafts of a terminal that is still open alone', async () => {
  const parent = join(FOLDER, `${process.ppid}.other.json`);
  const first = await open();

  await writeFile(
    parent,
    JSON.stringify({
      drafts: { 'chat-1': 'From the other terminal' },
      stashes: {},
      files: {},
      images: {},
      stashedImages: {},
    }),
  );
  await first.type('From this one');
  await first.sees('From this one');
  await first.leave();

  const second = await open();

  await second.sees('From this one');
  expect(await second.frame()).not.toContain('From the other terminal');
  expect(await Bun.file(parent).exists()).toBe(true);
});

test('takes over what other terminals left, entry by entry, and leaves a broken file alone', async () => {
  const gone = Bun.spawn(['true']);

  await gone.exited;

  const first = await open();

  await first.leave();
  await writeFile(join(FOLDER, 'left.broken.json'), '{');
  await writeFile(
    join(FOLDER, 'left.newer.json'),
    JSON.stringify({
      drafts: { 'chat-1': 'Still readable', 'chat-2': 7 },
      images: { 'chat-1': [{ id: 'x', image: { mimeType: 'image/avif', data: 'AA==' } }] },
    }),
  );
  await writeFile(
    join(FOLDER, `${gone.pid}.dead.json`),
    JSON.stringify({
      drafts: { 'chat-1': 'Before the crash' },
      stashes: {},
      files: {},
      images: {},
      stashedImages: {},
    }),
  );

  const second = await open();

  await second.sees('Before the crash');
  await second.sees('Still readable');
  expect(await readdir(FOLDER)).toContain('left.broken.json');
});
