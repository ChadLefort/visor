import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import type { GenerationHooks, HookApi } from '@earendil-works/pi-durable';

import { imageLabelsExtension } from './labels';

const hooks = imageLabelsExtension.hooks?.[0]?.handlers as Partial<GenerationHooks>;

const mended = async (messages: readonly Message[]) =>
  (await hooks.beforeRequest?.({ messages }, {} as HookApi, BACKGROUND_CONTEXT))?.messages;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString(
  'base64',
);

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64');

const user = (mimeType: string, data: string): Message => ({
  role: 'user',
  content: [
    { type: 'text', text: 'Look at this' },
    { type: 'image', mimeType, data },
  ],
  timestamp: 1,
});

test('an image labelled as WebP that holds a PNG is sent as a PNG', async () => {
  const messages = [user('image/webp', PNG), user('image/jpeg', JPEG)];
  const next = await mended(messages);

  expect(next?.[0]).toEqual(user('image/png', PNG));
  expect(next?.[1]).toBe(messages[1]);
});

test('tool results are mended too', async () => {
  const result: Message = {
    role: 'toolResult',
    toolCallId: 'call',
    toolName: 'screenshot',
    content: [{ type: 'image', mimeType: 'image/jpeg', data: PNG }],
    isError: false,
    timestamp: 1,
  };

  expect(await mended([result])).toMatchObject([
    { content: [{ type: 'image', mimeType: 'image/png' }] },
  ]);
});

test('history whose labels already match is sent untouched', async () => {
  const messages: Message[] = [
    user('image/png', PNG),
    { role: 'user', content: 'Hello', timestamp: 2 },
    user('image/png', Buffer.from('not a picture').toString('base64')),
  ];

  expect(await mended(messages)).toBeUndefined();
});

test('a picture sent without words loses its empty text block', async () => {
  const pictureOnly: Message = {
    role: 'user',
    content: [
      { type: 'text', text: '' },
      { type: 'image', mimeType: 'image/png', data: PNG },
    ],
    timestamp: 3,
  };

  expect(await mended([pictureOnly])).toEqual([
    { ...pictureOnly, content: [{ type: 'image', mimeType: 'image/png', data: PNG }] },
  ]);
});
