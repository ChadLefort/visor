import type { ImageContent, Message, TextContent } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { IMAGE_TYPES } from '@visor/shared/images/attachments';

import { sniffImageType } from '@/server/images/sniff';

// 24 base64 characters decode to 18 bytes, enough for every signature `sniffImageType` reads.
const HEAD_LENGTH = 24;

const isImageType = (type: string | undefined): type is ImageContent['mimeType'] =>
  IMAGE_TYPES.some((candidate) => candidate === type);

const relabel = (block: TextContent | ImageContent) => {
  if (block.type !== 'image') return block;

  const type = sniffImageType(Buffer.from(block.data.slice(0, HEAD_LENGTH), 'base64'));

  if (!isImageType(type) || type === block.mimeType) return block;

  return { ...block, mimeType: type };
};

const relabelMessage = (message: Message): Message => {
  if (message.role !== 'user' && message.role !== 'toolResult') return message;

  if (typeof message.content === 'string') return message;

  const content = message.content.map(relabel);

  if (content.every((block, index) => block === message.content[index])) return message;

  return { ...message, content } as Message;
};

/**
 * Gives every image the type its bytes say, or the same array when all already match.
 * Anthropic refuses a request whose image is labelled as another type, and one bad image in the
 * history would then fail every later turn, so this also mends conversations saved before the fix.
 */
export const relabelImages = (messages: readonly Message[]) => {
  const next = messages.map(relabelMessage);

  return next.some((message, index) => message !== messages[index]) ? next : messages;
};

export const imageLabelsExtension = defineExtension({
  name: 'durable.image-labels',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: (request) => {
        const messages = relabelImages(request.messages);

        return messages === request.messages ? undefined : { messages };
      },
    }),
  ],
});
