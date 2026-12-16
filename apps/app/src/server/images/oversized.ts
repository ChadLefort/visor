import type { ImageContent, Message, TextContent } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';

import { readImageDimensions } from './dimensions';
import { chatSizedImage, decodable } from './screenshot';

type Block = TextContent | ImageContent;

// oxlint-disable-next-line visor/comments -- Anthropic's per-side limit once a request holds over 20 images, on every platform
const MAX_SIDE = 3000;

// oxlint-disable-next-line visor/comments -- Photon takes a second or two an image, and history goes out every turn. A conversation with more oversized images than this evicts each one just before it is needed and shrinks them all every turn.
const MAX_SHRUNK = 256;
const shrunk = new Map<string, Promise<Block>>();

const leftOut = (block: ImageContent): TextContent => ({
  type: 'text',
  text: `An image (${block.mimeType}) was too large to send and was left out.`,
});

const shrink = async (block: ImageContent): Promise<Block> => {
  const prepared = await chatSizedImage(Buffer.from(block.data, 'base64'), block.mimeType).catch(
    () => undefined,
  );

  return prepared
    ? { type: 'image', data: prepared.data, mimeType: prepared.mimeType }
    : leftOut(block);
};

const cachedShrink = (block: ImageContent) => {
  const key = `${Bun.hash(block.data)}:${block.data.length}`;
  const known = shrunk.get(key);

  if (known) return known;

  if (shrunk.size >= MAX_SHRUNK) shrunk.delete(shrunk.keys().next().value ?? '');

  const next = shrink(block);

  shrunk.set(key, next);

  return next;
};

const fitBlock = async (block: Block): Promise<Block> => {
  if (block.type !== 'image') return block;

  const size = readImageDimensions(block.data);

  if (!size || (size.width <= MAX_SIDE && size.height <= MAX_SIDE)) return block;

  if (!decodable(size)) return leftOut(block);

  return cachedShrink(block);
};

const fitMessage = async (message: Message): Promise<Message> => {
  if (message.role !== 'user' && message.role !== 'toolResult') return message;

  if (typeof message.content === 'string') return message;

  const content = await Promise.all(message.content.map(fitBlock));

  return content.every((block, index) => block === message.content[index])
    ? message
    : { ...message, content };
};

// oxlint-disable-next-line visor/comments -- Claude Code shrinks only the copy it sends, and one refused image fails every later turn
/**
 * Shrinks every image in the history over the limit to chat size, or returns the same array when
 * none is. Not every way into a conversation caps an image's size, so a chat moved off Claude Code
 * can hold larger ones.
 */
export const oversizedImagesExtension = defineExtension({
  name: 'durable.oversized-images',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: async (request) => {
        const messages = await Promise.all(request.messages.map(fitMessage));

        return messages.some((message, index) => message !== request.messages[index])
          ? { messages }
          : undefined;
      },
    }),
  ],
});
