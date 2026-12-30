import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ImageContent, Message } from '@earendil-works/pi-ai';
import type { GenerationHooks, HookApi } from '@earendil-works/pi-durable';

import { readPixels } from './png';
import { gradientPng } from './png.fixture';
import { smallerImage, webpExtension } from './webp';

const hooks = webpExtension.hooks?.[0]?.handlers as Partial<GenerationHooks>;

const sentTo = async (provider: string, content: ImageContent[]) => {
  const messages: Message[] = [{ role: 'user', content, timestamp: 1 }];
  const api = { agent: async () => ({ model: { provider, modelId: 'model' } }) };

  const changed = await hooks.beforeRequest?.(
    { messages },
    api as unknown as HookApi,
    BACKGROUND_CONTEXT,
  );

  return (changed?.messages ?? messages)[0]?.content;
};

test('a provider that takes WebP gets the stored picture, and any other gets it back as PNG', async () => {
  const data = gradientPng(300, 200);
  const stored = await smallerImage({ type: 'image', mimeType: 'image/png', data });

  expect(stored.mimeType).toBe('image/webp');
  expect(await sentTo('openai-codex', [stored])).toEqual([stored]);

  const [first] = (await sentTo('openrouter', [stored])) ?? [];
  const [again] = (await sentTo('openrouter', [stored])) ?? [];

  if (typeof first !== 'object' || first.type !== 'image') throw new Error('No picture was sent.');

  expect(first.mimeType).toBe('image/png');
  expect(await readPixels(new Bun.Image(Buffer.from(first.data, 'base64')))).toEqual(
    await readPixels(new Bun.Image(Buffer.from(data, 'base64'))),
  );
  expect(again).toBe(first);
});

test('a photo the owner attached as lossy WebP goes out as it is', async () => {
  const webp = await new Bun.Image(Buffer.from(gradientPng(300, 200), 'base64'))
    .webp({ quality: 80 })
    .bytes();

  const photo: ImageContent = { type: 'image', mimeType: 'image/webp', data: webp.toBase64() };

  expect(await sentTo('openrouter', [photo])).toEqual([photo]);
});
