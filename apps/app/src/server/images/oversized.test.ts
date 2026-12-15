import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import type { GenerationHooks, HookApi } from '@earendil-works/pi-durable';

import { readImageDimensions } from './dimensions';
import { oversizedImagesExtension } from './oversized';
import { encodePng, paint } from './png.fixture';

const hooks = oversizedImagesExtension.hooks?.[0]?.handlers as Partial<GenerationHooks>;

const fitted = async (messages: readonly Message[]) =>
  (await hooks.beforeRequest?.({ messages }, {} as HookApi, BACKGROUND_CONTEXT))?.messages;

const png = (width: number, height: number) =>
  Buffer.from(encodePng(paint(width, height, (x) => [x % 256, 0, 0]))).toString('base64');

const imageOf = (message: Message | undefined) => {
  const block = typeof message?.content === 'string' ? undefined : message?.content[1];

  return block?.type === 'image' ? block : undefined;
};

const user = (data: string): Message => ({
  role: 'user',
  content: [
    { type: 'text', text: 'Look at this' },
    { type: 'image', mimeType: 'image/png', data },
  ],
  timestamp: 1,
});

test('an image wider than Anthropic takes is shrunk to chat size before it is sent', async () => {
  const small = user(png(40, 30));
  const next = await fitted([small, user(png(3200, 12))]);

  expect(next?.[0]).toBe(small);
  expect(readImageDimensions(imageOf(next?.[1])?.data ?? '')).toEqual({
    width: 2000,
    height: 8,
  });
});

test('history whose images all fit is sent untouched', async () => {
  expect(
    await fitted([user(png(3000, 20)), { role: 'user', content: 'Hi', timestamp: 2 }]),
  ).toBeUndefined();
});

test('an image too large to decode is left out with a note', async () => {
  const header = Buffer.from(encodePng(paint(1, 1, () => [0, 0, 0])));

  header.writeUInt32BE(20_000, 16);

  const next = await fitted([user(header.toString('base64'))]);

  expect(next?.[0]?.content[1]).toMatchObject({
    type: 'text',
    text: expect.stringContaining('left out'),
  });
});
