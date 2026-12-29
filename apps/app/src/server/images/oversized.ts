import type { ImageContent, Message, TextContent } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook, ToolTask } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { CHAT_IMAGE_SIDE } from '@visor/shared/images/attachments';
import { LRUCache } from 'lru-cache';

import { readImageDimensions } from './dimensions';
import { chatSizedImage, decodable } from './screenshot';
import { smallerImage } from './webp';

type Block = TextContent | ImageContent;

const logger = getLogger(['visor', 'images']);

// oxlint-disable-next-line visor/comments -- Anthropic's per-side limit once a request holds over 20 images, on every platform
const MAX_SIDE = 3000;

const leftOut = (block: ImageContent): TextContent => ({
  type: 'text',
  text: `An image (${block.mimeType}) was too large to send and was left out.`,
});

const shrink = async (block: ImageContent): Promise<Block> => {
  const prepared = await chatSizedImage(Buffer.from(block.data, 'base64'), block.mimeType);

  return prepared
    ? { type: 'image', data: prepared.data, mimeType: prepared.mimeType }
    : leftOut(block);
};

// oxlint-disable-next-line visor/comments -- pi-images takes ~0.2 s on a large photo and history goes out every turn; Anthropic takes at most 32 MB a request, so this keeps one request's images with room to spare. lru-cache runs one fetch per key and stores no rejection.
const shrunk = new LRUCache<string, Block, ImageContent>({
  maxSize: 64 * 1024 * 1024,
  sizeCalculation: (block) => (block.type === 'image' ? block.data.length : block.text.length),
  fetchMethod: (_key, _stale, { context }) => shrink(context),
});

const fitImage = async (block: ImageContent, maxSide: number): Promise<Block> => {
  const size = readImageDimensions(block.data);

  if (!size || (size.width <= maxSide && size.height <= maxSide)) return block;

  if (!decodable(size)) return leftOut(block);

  const key = `${Bun.hash(block.data)}:${block.data.length}`;

  return (await shrunk.fetch(key, { context: block })) ?? block;
};

const fitBlocks = async (
  content: readonly Block[],
  fit: (block: ImageContent) => Promise<Block>,
  failed: (block: ImageContent) => Block,
) => {
  const fitted: Block[] = [];

  for (const block of content) {
    fitted.push(
      block.type === 'image'
        ? await fit(block).catch((error: unknown) => {
            logger.warning('Visor could not shrink an image: {error}', { error });

            return failed(block);
          })
        : block,
    );
  }

  return fitted.every((block, index) => block === content[index]) ? undefined : fitted;
};

const storedImage = async (block: ImageContent) => {
  const fitted = await fitImage(block, CHAT_IMAGE_SIDE);

  return fitted.type === 'image' ? smallerImage(fitted) : fitted;
};

const fitForStorage = (content: readonly Block[]) =>
  fitBlocks(content, storedImage, (block) => block);

export const fitStoredImages = async (content: Block[]) =>
  (await fitForStorage(content)) ?? content;

const fitMessage = async (message: Message): Promise<Message> => {
  if (message.role !== 'user' && message.role !== 'toolResult') return message;

  if (typeof message.content === 'string') return message;

  const content = await fitBlocks(message.content, (block) => fitImage(block, MAX_SIDE), leftOut);

  return content ? { ...message, content } : message;
};

// oxlint-disable-next-line visor/comments -- Claude Code shrinks only the copy it sends, and one refused image fails every later turn
/**
 * Shrinks every tool result image over chat size and packs PNGs tighter before they are stored, and before each request every
 * image in the history over the limit, leaving the request alone when none is. History saved before
 * entries were shrunk, or moved off Claude Code, can hold larger ones; history within the limit stays
 * as it is so its prompt cache holds.
 */
export const oversizedImagesExtension = defineExtension({
  name: 'durable.oversized-images',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: async (request) => {
        const messages: Message[] = [];

        for (const message of request.messages) messages.push(await fitMessage(message));

        return messages.some((message, index) => message !== request.messages[index])
          ? { messages }
          : undefined;
      },
    }),
    hook(ToolTask, {
      afterTool: async (call, result) => {
        // oxlint-disable-next-line visor/comments -- pi-durable hands a nested call's result to the program that made it, not to the model
        if (call.parent || !result.output) return undefined;

        const output = await fitForStorage(result.output);

        return output && { ...result, output };
      },
    }),
  ],
});
