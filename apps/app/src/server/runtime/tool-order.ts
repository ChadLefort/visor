import type { Message } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { byToolOrder } from '@visor/shared/tools/tool-catalog';

const ordered = (message: Message): Message =>
  message.role === 'system' && message.toolsAdded
    ? { ...message, toolsAdded: message.toolsAdded.toSorted(byToolOrder) }
    : message;

// oxlint-disable-next-line visor/comments
// Pi Durable offers tools in the order their extensions install, which scatters related tools.
export const toolOrderExtension = defineExtension({
  name: 'durable.tool-order',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) => ({ messages: messages.map(ordered) }),
    }),
  ],
});
