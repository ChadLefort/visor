import type { ImageContent, Message, TextContent } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { IMAGE_TYPES } from '@visor/shared/images/attachments';

import { sniffImageType } from '~/server/images/sniff';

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

const blank = (block: TextContent | ImageContent) => block.type === 'text' && !block.text.trim();

const mendMessage = (message: Message): Message => {
  if (message.role !== 'user' && message.role !== 'toolResult') return message;

  if (typeof message.content === 'string') return message;

  const relabelled = message.content.map(relabel);

  // A picture sent without words came with an empty text block, which Anthropic refuses.
  const content = relabelled.some((block) => !blank(block))
    ? relabelled.filter((block) => !blank(block))
    : relabelled;

  if (
    content.length === message.content.length &&
    content.every((block, index) => block === message.content[index])
  ) {
    return message;
  }

  return { ...message, content } as Message;
};

/**
 * Gives every image the type its bytes say and drops blank text beside other blocks, or returns the
 * same array when nothing changes. Anthropic refuses a request with a mislabelled image or an empty
 * text block, and one bad message in the history would then fail every later turn, so this also
 * mends conversations saved before the fixes.
 */
export const mendImageMessages = (messages: readonly Message[]) => {
  const next = messages.map(mendMessage);

  return next.some((message, index) => message !== messages[index]) ? next : messages;
};

export const imageLabelsExtension = defineExtension({
  name: 'durable.image-labels',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: (request) => {
        const messages = mendImageMessages(request.messages);

        return messages === request.messages ? undefined : { messages };
      },
    }),
  ],
});
