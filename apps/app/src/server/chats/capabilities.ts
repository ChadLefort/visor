import type { Context } from '@earendil-works/chord/context';
import { section } from '@earendil-works/pi-durable';
import type { ConversationId, DocumentReader, PromptSection } from '@earendil-works/pi-durable';
import { isGeneralChat } from '@visor/shared/chats/ticket';

import { readOwnedItem } from '~/server/workflow/documents';

// Prompts and tools inherit the same capabilities from the owning conversation.
export const isPersonalConversation = async (
  read: DocumentReader,
  id: ConversationId,
  context: Context,
) => {
  const { item } = await readOwnedItem(read, id, context);

  return Boolean(item && isGeneralChat(item));
};

export const requirePersonal = async (
  read: DocumentReader,
  id: ConversationId,
  what: string,
  context: Context,
) => {
  if (!(await isPersonalConversation(read, id, context))) {
    throw new Error(`${what} only work in chats without a project.`);
  }
};

export const personalSection = (key: string, render: PromptSection['render']) =>
  section(key, async (input, context) =>
    (await isPersonalConversation(input.read, input.conversationId, context))
      ? render(input, context)
      : undefined,
  );
