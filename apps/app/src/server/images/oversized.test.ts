import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import type { GenerationHooks, HookApi, ToolHooks } from '@earendil-works/pi-durable';

import { readImageDimensions } from './dimensions';
import { oversizedImagesExtension } from './oversized';
import { decodePng } from './png';
import { encodePng, gradientPng, paint } from './png.fixture';

const [generation, tool] = oversizedImagesExtension.hooks ?? [];
const hooks = generation?.handlers as Partial<GenerationHooks>;
const toolHooks = tool?.handlers as Partial<ToolHooks>;

const fitted = async (messages: readonly Message[]) =>
  (await hooks.beforeRequest?.({ messages }, {} as HookApi, BACKGROUND_CONTEXT))?.messages;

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

const screenshot = async (data: string) =>
  toolHooks.afterTool?.(
    { type: 'toolCall', id: 'call-1', name: 'screenshot', arguments: {} },
    { output: [{ type: 'image', mimeType: 'image/png', data }] },
    {} as HookApi,
    BACKGROUND_CONTEXT,
  );

test('an image wider than Anthropic takes is shrunk to chat size before it is sent', async () => {
  const small = user(gradientPng(40, 30));
  const next = await fitted([small, user(gradientPng(3200, 12))]);

  expect(next?.[0]).toBe(small);
  expect(readImageDimensions(imageOf(next?.[1])?.data ?? '')).toEqual({
    width: 2000,
    height: 8,
  });
});

test('history whose images all fit is sent untouched', async () => {
  expect(
    await fitted([user(gradientPng(3000, 20)), { role: 'user', content: 'Hi', timestamp: 2 }]),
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

test('a history with many oversized images reuses each shrunk image on the next turn', async () => {
  const history = Array.from({ length: 40 }, (_, index) => user(gradientPng(3001 + index, 4)));
  const first = await fitted(history);
  const second = await fitted(history);

  expect(first?.every((message) => imageOf(message) !== undefined)).toBe(true);
  expect(second?.map(imageOf)).toHaveLength(40);
  second?.forEach((message, index) => expect(imageOf(message)).toBe(imageOf(first?.[index])));
});

test('a tool result image over chat size is stored shrunk, and later turns send it as stored', async () => {
  const result = await screenshot(gradientPng(3200, 12));
  const image = result?.output?.[0];

  expect(readImageDimensions(image?.type === 'image' ? image.data : '')).toEqual({
    width: 2000,
    height: 8,
  });
  expect(
    await fitted([
      {
        role: 'toolResult',
        toolCallId: 'call-1',
        toolName: 'screenshot',
        content: result?.output ?? [],
        isError: false,
        timestamp: 1,
      },
    ]),
  ).toBeUndefined();
});

test('a tool result PNG is stored as WebP with the same pixels in fewer bytes', async () => {
  const shot = paint(640, 400, (x, y) => [(x >> 3) * 3, (y >> 3) * 5, (x * y) % 7, 255]);
  const png = Buffer.from(encodePng(shot)).toString('base64');
  const image = (await screenshot(png))?.output?.[0];

  if (image?.type !== 'image') throw new Error('The picture was not stored.');

  const stored = Buffer.from(image.data, 'base64');

  expect(image.mimeType).toBe('image/webp');
  expect(image.data.length).toBeLessThan(png.length);
  expect(readImageDimensions(image.data)).toEqual({ width: 640, height: 400 });
  expect(decodePng(await new Bun.Image(stored).png().bytes())).toEqual(shot);
});

test('a JPEG, and a PNG that WebP cannot make smaller or whole, are stored as they came', async () => {
  const png = Buffer.from(gradientPng(300, 200), 'base64');
  const jpeg = Buffer.from(await new Bun.Image(png).jpeg().bytes()).toString('base64');
  const animation = Buffer.concat([png.subarray(0, 33), Buffer.alloc(12), png.subarray(33)]);
  const deep = Buffer.from(png);

  animation.write('acTL', 37);
  deep[24] = 16;

  for (const data of [
    jpeg,
    animation.toString('base64'),
    deep.toString('base64'),
    png.subarray(0, 40).toString('base64'),
  ]) {
    expect(await screenshot(data)).toBeUndefined();
  }
});
