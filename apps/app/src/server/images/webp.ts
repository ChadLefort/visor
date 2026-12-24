import type { ImageContent, Message } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { LRUCache } from 'lru-cache';

import { readImageDimensions } from './dimensions';
import { decodable } from './screenshot';
import { sniffImageType } from './sniff';

// oxlint-disable-next-line visor/comments -- the providers whose documentation lists WebP input; others may sit in front of a server that can't read it
const TAKES_WEBP: ReadonlySet<string> = new Set([
  'anthropic',
  'claude-code',
  'openai',
  'openai-codex',
  'github-copilot',
  'google',
  'google-vertex',
  'xai',
]);

// oxlint-disable-next-line visor/comments -- WebP holds 8 bits a channel, and a still copy would lose an animation's frames or an orientation tag
const LOST_CHUNKS = new Set(['acTL', 'eXIf']);

const keepsEverything = (png: Buffer) => {
  if ((png[24] ?? 0) > 8) return false;

  for (let at = 8; at + 8 <= png.length; at += png.readUInt32BE(at) + 12) {
    if (LOST_CHUNKS.has(png.toString('latin1', at + 4, at + 8))) return false;
  }

  return true;
};

export const smallerImage = async (block: ImageContent): Promise<ImageContent> => {
  const bytes = Buffer.from(block.data, 'base64');
  const size = readImageDimensions(block.data);

  if (
    sniffImageType(bytes) !== 'image/png' ||
    !size ||
    !decodable(size) ||
    !keepsEverything(bytes)
  ) {
    return block;
  }

  const webp = await new Bun.Image(bytes).webp({ lossless: true }).bytes();

  return webp.length < bytes.length
    ? { type: 'image', mimeType: 'image/webp', data: webp.toBase64() }
    : block;
};

const isLosslessWebp = ({ data }: ImageContent) => {
  const head = Buffer.from(data.slice(0, 24), 'base64');

  return sniffImageType(head) === 'image/webp' && Buffer.from(data, 'base64').includes('VP8L');
};

const pngs = new LRUCache<string, ImageContent, ImageContent>({
  maxSize: 64 * 1024 * 1024,
  sizeCalculation: (block) => block.data.length,
  fetchMethod: async (_key, _stale, { context }) => {
    const png = await new Bun.Image(Buffer.from(context.data, 'base64')).png().bytes();

    return { type: 'image', mimeType: 'image/png', data: png.toBase64() };
  },
});

const withPngs = async (message: Message): Promise<Message> => {
  if (message.role !== 'user' && message.role !== 'toolResult') return message;

  if (typeof message.content === 'string') return message;

  const content = await Promise.all(
    message.content.map(async (block) =>
      block.type === 'image' && isLosslessWebp(block)
        ? ((await pngs.fetch(`${Bun.hash(block.data)}:${block.data.length}`, {
            context: block,
          })) ?? block)
        : block,
    ),
  );

  return content.some((block, index) => block !== message.content[index])
    ? { ...message, content }
    : message;
};

export const webpExtension = defineExtension({
  name: 'durable.webp-images',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: async (request, api, context) => {
        const { model } = await api.agent(context);

        if (!model || TAKES_WEBP.has(model.provider)) return undefined;

        const messages = await Promise.all(request.messages.map(withPngs));

        return messages.some((message, index) => message !== request.messages[index])
          ? { messages }
          : undefined;
      },
    }),
  ],
});
