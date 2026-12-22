import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';
import { readImage } from './read-image';

const DATA =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const PNG = { mimeType: 'image/png', data: DATA } as const;
const bytes = Uint8Array.fromBase64(DATA);

let folder = '';
let chat: Awaited<ReturnType<typeof openChat>> | undefined;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-images-'));
  await writeFile(join(folder, 'login page.png'), bytes);
  await writeFile(join(folder, 'second.png'), bytes);
});

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (
  changes: Partial<ConversationSnapshot> = {},
  answers?: Record<string, unknown>,
) => {
  chat = await openChat(conversationFixture(changes), answers);
  await chat.sees('Fix the login redirect');

  return chat;
};

const dropped = (name: string) => join(folder, name).replaceAll(' ', String.raw`\ `);

test('takes images off by click and by backspace', async () => {
  const { paste, sees, gone, click, press } = await open();

  await paste(dropped('login page.png'));
  await sees('Image #1  login page.png');
  await paste(dropped('second.png'));
  await sees('Image #2  second.png');
  await click('×');
  await gone('login page.png');
  await sees('Image #1  second.png');
  await press('BACKSPACE');
  await gone('Image #1');
});

test('starts a new chat and a side chat with their images', async () => {
  const { press, paste, sees, type, enter, posted, lastPosted } = await open(
    {},
    {
      '/api/chats': { key: chatTicket.key },
    },
  );

  await paste(dropped('second.png'));
  await sees('Image #1');
  await type('/btw What is this?');
  await enter();
  expect(await posted('/api/chats')).toMatchObject({ sideOf: chatTicket.key, images: [PNG] });

  await sees('Reply to Visor...');
  await type('/new');
  await enter();
  await sees('What should change in');
  await paste(dropped('login page.png'));
  await sees('login page.png');
  await enter();
  await sees('Reply to Visor...');
  expect(lastPosted('/api/chats')).toMatchObject({ content: '', images: [PNG] });
  await press('k', { ctrl: true });
});

test('opens an image of the conversation in the default viewer', async () => {
  const bin = await mkdtemp(join(tmpdir(), 'visor-open-'));
  const opening = join(bin, 'opening');
  const url = '/api/tickets/chat-1/images/1/0';
  const path = process.env.PATH ?? '';

  for (const name of ['open', 'xdg-open']) {
    await writeFile(join(bin, name), `#!/bin/sh\nprintf %s "$1" > '${opening}'\n`);
    await chmod(join(bin, name), 0o755);
  }

  await Bun.spawn(['mkfifo', opening]).exited;
  process.env.PATH = `${bin}${delimiter}${path}`;

  try {
    const { press, sees, enter } = await open(
      {
        messages: [
          {
            id: '1',
            role: 'user',
            text: 'Look at this',
            images: [{ mimeType: 'image/png', url, width: 640, height: 480 }],
          },
        ],
      },
      { [url]: new Blob([bytes]) },
    );

    await sees('Image #1  PNG · 640 × 480');
    await press('k', { ctrl: true });
    await sees('Open image');
    await enter();

    const opened = await readFile(opening, 'utf8');

    expect(new Uint8Array(await readFile(opened))).toEqual(bytes);
  } finally {
    process.env.PATH = path;
  }
});

test('shrinks a big image as the app does, and refuses what is no image', async () => {
  const big = await new Bun.Image(bytes).resize(2400, 1200).png().bytes();
  const { mimeType, data } = await readImage(big);
  const { width, height } = await new Bun.Image(Uint8Array.fromBase64(data)).metadata();

  expect({ mimeType, width, height }).toEqual({ mimeType: 'image/webp', width: 1600, height: 800 });
  await expect(readImage(new TextEncoder().encode('Notes'))).rejects.toThrow('Attach a PNG');
});

test('sends the images whose files were dropped, and keeps them when the send is refused', async () => {
  const { paste, sees, gone, enter, type, refuse, allow, sentAll } = await open();

  refuse('messages', 'Visor is busy.');
  await paste(`${dropped('login page.png')} ${dropped('second.png')}`);
  await sees('Image #2');
  await sees('login page.png');
  await type('Like these');
  await enter();
  await sentAll('messages', 1);
  await sees('Visor is busy.');
  await sees('Like these');
  await sees('Image #2');

  allow('messages');
  await enter();

  const [, second] = await sentAll('messages', 2);

  expect(second).toMatchObject({ content: 'Like these', images: [PNG, PNG] });
  await gone('Image #1');
});

test('attaches the image on the clipboard, or the one a command names', async () => {
  const clipboard = spyOn(Bun.Image, 'fromClipboard').mockImplementation(
    () => new Bun.Image(bytes),
  );

  try {
    const { press, sees, type, enter } = await open();

    await press('v', { ctrl: true });
    await sees('Image #1');
    await type(`/attach ${join(folder, 'login page.png')}`);
    await enter();
    await sees('Image #2  login page.png');
    await type(`/attach ${join(folder, 'gone.png')}`);
    await enter();
    await sees('There is no file at');
  } finally {
    clipboard.mockRestore();
  }
});

test('stops at the number of images a message holds', async () => {
  const { paste, sees, gone } = await open();

  await paste(Array.from({ length: 7 }, () => dropped('second.png')).join(' '));
  await sees('Attach up to 6 images.');
  await sees('Image #6');
  await gone('Image #7');
});

test('waits for an image that is still being read before it sends', async () => {
  const read = Promise.withResolvers<void>();

  const metadata = spyOn(Bun.Image.prototype, 'metadata').mockImplementation(async () => {
    await read.promise;

    return { format: 'png', width: 1, height: 1 };
  });

  try {
    const { paste, sees, enter, type, sentAll } = await open();

    await paste(dropped('second.png'));
    await sees('second.png');
    await type('Look');
    await enter();
    await type(' here');
    await sees('Look here');
    read.resolve();
    await sees('Image #1');
    await enter();
    expect(await sentAll('messages', 1)).toMatchObject([{ content: 'Look here', images: [PNG] }]);
  } finally {
    metadata.mockRestore();
  }
});
