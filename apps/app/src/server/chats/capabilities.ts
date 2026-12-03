import type { Context } from '@earendil-works/chord/context';
import { section } from '@earendil-works/pi-durable';
import type { ConversationId, DocumentReader, PromptSection } from '@earendil-works/pi-durable';
import { toolInfo } from '@visor/shared/tools/tool-catalog';
import { isGeneralChat } from '@visor/shared/types';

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

// oxlint-disable-next-line visor/comments
// Conversations saved before tools merged keep their scope under the old names, missing the merged ones.
export const fitsConversation = (name: string, personal: boolean) => {
  const scope = toolInfo(name)?.scope;

  return !scope || (scope === 'personal') === personal;
};

export const personalSection = (key: string, render: PromptSection['render']) =>
  section(key, async (input, context) =>
    (await isPersonalConversation(input.read, input.conversationId, context))
      ? render(input, context)
      : undefined,
  );
